import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.mjs';
import {openDb,makeInvite,passwordHash} from '../db.mjs';
const password=randomBytes(24).toString('hex');
async function setup(t){const db=openDb(':memory:',{noah:'noah@example.test',ethan:'ethan@example.test',godol:'seth@example.test'});const {server}=createApp({db,origin:'http://board.test'});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(()=>{db.close();r();})));const base='http://127.0.0.1:'+server.address().port;
 async function request(path,{method='GET',data,cookie,csrf,origin='http://board.test'}={}){const r=await fetch(base+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})},body:data?JSON.stringify(data):undefined});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers};}
 async function account(id,name,email){const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);const raw=await makeInvite(db,id,name||u.name,email||u.email);assert.equal((await request('activate',{method:'POST',data:{token:raw,password}})).status,200);const r=await request('login',{method:'POST',data:{email:email||u.email,password}});assert.equal(r.status,200);return {cookie:r.cookie,csrf:r.body.csrf,user:r.body.user};}
 return {db,request,account,base};}
const task=(ownerId)=>({title:'Prepare chapter program',ownerId,status:'Not started',priority:'High',due:'2026-11-30',notes:'Bring two ideas'});
const event=()=>({title:'Board planning',type:'Board meeting',start:'2026-12-01T23:00:00Z',end:'2026-12-02T00:00:00Z',location:'Chapter room',agenda:'1. Programs\n2. Next steps',minutes:''});
test('private API, security headers, origin and CSRF protections',async t=>{const {request,account,base}=await setup(t);assert.equal((await request('board')).status,401);const admin=await account('noah');assert.equal((await request('tasks',{method:'POST',cookie:admin.cookie,data:task('noah')})).status,403);assert.equal((await request('tasks',{method:'POST',...admin,origin:'https://evil.example',data:task('noah')})).status,403);const home=await fetch(base);assert.equal(home.status,200);assert.ok(home.headers.get('content-security-policy').includes("script-src 'self'"));assert.equal((await fetch(base+'/db.mjs')).status,404);assert.ok(admin.cookie.includes('aza_session='));});
test('one-time invitations, expiry, password policy and fixed admins',async t=>{const {db,request,account}=await setup(t);const raw=await makeInvite(db,'godol','Seth Borenstein','seth@example.test');assert.equal((await request('activate',{method:'POST',data:{token:raw,password:'short'}})).status,400);assert.equal((await request('activate',{method:'POST',data:{token:raw,password}})).status,200);assert.equal((await request('activate',{method:'POST',data:{token:raw,password}})).status,400);const admin=await account('noah');assert.equal((await request('invite',{method:'POST',...admin,data:{id:'ethan',name:'Imposter',email:'evil@example.com'}})).status,400);const expiry=await await makeInvite(db,'sgan','QA Member','qa@example.com');db.prepare('UPDATE invites SET expires=0 WHERE user_id=?').run('sgan');assert.equal((await request('activate',{method:'POST',data:{token:expiry,password}})).status,400);const roster=(await request('board',admin)).body.users;assert.equal(roster.filter(x=>x.admin).length,3);assert.equal(roster.length,10);assert.equal(roster.find(x=>x.id==='moreh').name,null);});
test('shared task visibility, ownership, reassignment and conflict protection',async t=>{const {request,account}=await setup(t);const admin=await account('noah'),member=await account('sgan','QA Member','qa@example.com'),other=await account('moreh','Other Member','other@example.com');assert.equal((await request('tasks',{method:'POST',...member,data:task('moreh')})).status,403);const created=await request('tasks',{method:'POST',...member,data:task('sgan')});assert.equal(created.status,201);let b=(await request('board',other)).body;assert.equal(b.records.length,1);assert.equal(b.users[0].email,undefined);let existing=b.records[0];assert.equal((await request('tasks/'+created.body.id,{method:'PUT',...other,data:{...existing,status:'Done'}})).status,403);assert.equal((await request('tasks/'+created.body.id,{method:'PUT',...member,data:{...existing,ownerId:'moreh'}})).status,403);assert.equal((await request('tasks/'+created.body.id,{method:'PUT',...member,data:{...existing,status:'In progress'}})).status,200);assert.equal((await request('tasks/'+created.body.id,{method:'PUT',...admin,data:{...existing,status:'Done'}})).status,409);existing=(await request('board',admin)).body.records[0];assert.equal((await request('tasks/'+created.body.id,{method:'PUT',...admin,data:{...existing,ownerId:'moreh'}})).status,200);assert.equal((await request('tasks/'+created.body.id,{method:'DELETE',...other,data:{version:3}})).status,403);assert.equal((await request('tasks/'+created.body.id,{method:'DELETE',...admin,data:{version:3}})).status,200);});
test('meeting agendas and minutes, self RSVP, admin attendance and announcements',async t=>{const {request,account}=await setup(t);const admin=await account('godol'),member=await account('sgan','QA Member','qa@example.com');assert.equal((await request('events',{method:'POST',...member,data:event()})).status,403);assert.equal((await request('events',{method:'POST',...admin,data:{...event(),end:'2026-01-01'}})).status,400);const created=await request('events',{method:'POST',...admin,data:event()});const id=created.body.id;assert.equal(created.status,201);assert.equal((await request('events/'+id+'/rsvp',{method:'POST',...member,data:{version:1,status:'Going',userId:'noah'}})).status,200);assert.equal((await request('events/'+id+'/attendance',{method:'POST',...member,data:{version:2,status:'Present',userId:'sgan'}})).status,403);assert.equal((await request('events/'+id+'/attendance',{method:'POST',...admin,data:{version:2,status:'Present',userId:'sgan'}})).status,200);let saved=(await request('board',admin)).body.records[0];assert.equal(saved.rsvp.sgan,'Going');assert.equal(saved.rsvp.noah,undefined);assert.equal(saved.attendance.sgan,'Present');assert.equal((await request('events/'+id,{method:'PUT',...admin,data:{...saved,minutes:'Agreed to draft a program.'}})).status,200);saved=(await request('board',admin)).body.records[0];assert.equal(saved.minutes,'Agreed to draft a program.');assert.equal(saved.attendance.sgan,'Present');assert.equal((await request('announcements',{method:'POST',...member,data:{title:'Test',text:'Test'}})).status,403);assert.equal((await request('announcements',{method:'POST',...admin,data:{title:'Next meeting',text:'Check agenda',pinned:true}})).status,201);});
test('signed-in members can edit agenda and minutes without changing other event fields',async t=>{
 const {db,request,account}=await setup(t);
 const admin=await account('godol');
 const member=await account('sgan','QA Member','qa@example.test');
 const original={...event(),rsvp:{sgan:'Going'},attendance:{sgan:'Present'},customField:'keep'};
 delete original.minutes;
 db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?)').run('legacy-meeting','events',JSON.stringify(original),1,'godol',new Date().toISOString());
 const edit=(field,data,session=member)=>request('events/legacy-meeting/'+field,{method:'POST',...session,data});

 for(const field of ['agenda','minutes']){
  assert.equal((await edit(field,{version:1,text:'Unauthorized'},{})).status,401);
  assert.equal((await edit(field,{version:1,text:'Missing token'},{cookie:member.cookie})).status,403);
  assert.equal((await edit(field,{version:1,text:null})).status,400);
 }
 const agenda=await edit('agenda',{version:1,text:'  One\nTwo  ',title:'Ignore',minutes:'Ignore'});
 assert.equal(agenda.status,200);
 assert.equal(agenda.body.event.version,2);
 assert.equal(agenda.body.event.agenda,'One\nTwo');
 assert.equal(agenda.body.event.minutes,undefined);
 assert.equal((await edit('minutes',{version:1,text:'Stale'})).status,409);

 const minutes=await edit('minutes',{version:2,text:'Decision recorded.',agenda:'Ignore'});
 assert.equal(minutes.status,200);
 assert.equal(minutes.body.event.version,3);
 const cleared=await edit('agenda',{version:3,text:''},admin);
 assert.equal(cleared.status,200);
 const {id,kind,version,updatedAt,...saved}=(await request('board',member)).body.records[0];
 assert.equal(id,'legacy-meeting');
 assert.equal(kind,'events');
 assert.equal(version,4);
 assert.ok(updatedAt);
 assert.deepEqual(saved,{...original,agenda:'',minutes:'Decision recorded.'});
 const {audit}=(await request('board',admin)).body;
 assert.deepEqual(audit.filter(entry=>entry.target===id).map(({actor,action})=>[actor,action]),[
  ['godol','update agenda'],['sgan','update minutes'],['sgan','update agenda']
 ]);
});
test('reassignment revokes old access and redeemed reset revokes sessions',async t=>{const {db,request,account}=await setup(t);const admin=await account('noah'),member=await account('sgan','QA Member','qa@example.com');assert.equal((await request('invite',{method:'POST',...admin,data:{id:'sgan',name:'Replacement',email:'replacement@example.com'}})).status,201);assert.equal((await request('board',member)).status,401);assert.equal(db.prepare('SELECT password FROM users WHERE id=?').get('sgan').password,null);const reset=await request('invite',{method:'POST',...admin,data:{id:'noah',name:'Noah Alter',email:'noah@example.test'}});assert.equal((await request('board',admin)).status,200);const raw=new URL(reset.body.url).hash.slice(8);assert.equal((await request('activate',{method:'POST',data:{token:raw,password:password+'new'}})).status,200);assert.equal((await request('board',admin)).status,401);});
test('bad credentials and rate limiting',async t=>{const {request}=await setup(t);for(let i=0;i<10;i++)assert.equal((await request('login',{method:'POST',data:{email:'nobody@example.com',password:'incorrect'}})).status,401);assert.equal((await request('login',{method:'POST',data:{email:'nobody@example.com',password:'incorrect'}})).status,429);});
test('persistent records and assigned accounts survive reopening',async()=>{const dir=mkdtempSync(join(tmpdir(),'aza-test-'));try{const file=join(dir,'board.sqlite');let db=openDb(file);await makeInvite(db,'sgan','QA Member','qa@example.com');db.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash(password),'sgan');db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?)').run('persistent-task','tasks',JSON.stringify(task('sgan')),1,'sgan',new Date().toISOString());db.close();db=openDb(file);assert.equal(db.prepare('SELECT name FROM users WHERE id=?').get('sgan').name,'QA Member');assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n,1);assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n,10);db.close();}finally{rmSync(dir,{recursive:true,force:true});}});
test('stealing transfers an unfinished task, preserves history and cannot forge points',async t=>{
 const {request,account}=await setup(t);const admin=await account('noah'),member=await account('sgan','QA Member','qa@example.com'),former=await account('moreh','Former Owner','former@example.test');
 const created=await request('tasks',{method:'POST',...admin,data:{...task('moreh'),due:'2000-01-01',completion:{points:999,userId:'sgan'},claim:{by:'sgan',overdue:true}}});assert.equal(created.status,201);
 let saved=(await request('board',member)).body.records.find(x=>x.id===created.body.id);assert.equal(saved.completion,null);assert.equal(saved.claim,null);
 assert.equal((await request('tasks/'+saved.id+'/steal',{method:'POST',cookie:member.cookie,data:{version:1}})).status,403);
 assert.equal((await request('tasks/'+saved.id+'/steal',{method:'POST',...member,data:{version:99}})).status,409);
 assert.equal((await request('tasks/'+saved.id+'/steal',{method:'POST',...member,data:{version:1,ownerId:'noah'}})).status,200);
 saved=(await request('board',admin)).body.records.find(x=>x.id===saved.id);assert.equal(saved.ownerId,'sgan');assert.equal(saved.due,'2000-01-01');assert.equal(saved.status,'Not started');assert.equal(saved.claim.from,'moreh');assert.equal(saved.claim.overdue,true);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...former,data:{...saved,status:'Done'}})).status,403);
 assert.equal((await request('tasks/'+saved.id+'/steal',{method:'POST',...member,data:{version:saved.version}})).status,400);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...member,data:{...saved,status:'Done',completion:{points:999},stealHistory:[]}})).status,200);
 let board=(await request('board',admin)).body;saved=board.records.find(x=>x.id===saved.id);assert.equal(saved.completion.points,15);assert.equal(saved.completion.userId,'sgan');assert.equal(saved.stealHistory.length,1);assert.equal(board.game.leaderboard.find(x=>x.userId==='sgan').points,15);
 assert.equal((await request('tasks/'+saved.id+'/steal',{method:'POST',...admin,data:{version:saved.version}})).status,400);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...member,data:{...saved,notes:'Updated without another reward'}})).status,200);
 board=(await request('board',admin)).body;assert.equal(board.game.leaderboard.find(x=>x.userId==='sgan').points,15);saved=board.records.find(x=>x.id===saved.id);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...member,data:{...saved,status:'In progress'}})).status,200);board=(await request('board',admin)).body;assert.equal(board.game.leaderboard.find(x=>x.userId==='sgan').points,0);
});
test('task completion awards on-time points to its owner and old versions cannot double award',async t=>{
 const {request,account}=await setup(t);const admin=await account('noah');
 const created=await request('tasks',{method:'POST',...admin,data:{...task('godol'),due:'2099-12-31'}});let saved=(await request('board',admin)).body.records.find(x=>x.id===created.body.id);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...admin,data:{...saved,status:'Done'}})).status,200);
 assert.equal((await request('tasks/'+saved.id,{method:'PUT',...admin,data:{...saved,status:'Done'}})).status,409);
 const board=(await request('board',admin)).body;assert.equal(board.game.leaderboard.find(x=>x.userId==='godol').points,15);assert.equal(board.game.leaderboard.find(x=>x.userId==='noah').points,0);
});
test('usage is admin-only, records logins and deduplicates active time across tabs',async t=>{
 const {request,account,db}=await setup(t);const admin=await account('noah'),member=await account('sgan','QA Member','member@example.test');
 assert.equal((await request('usage')).status,401);
 assert.equal((await request('usage',member)).status,403);
 assert.equal((await request('usage/pulse',{method:'POST',cookie:member.cookie})).status,403);
 assert.equal((await request('usage/pulse',{method:'POST',...member})).status,200);
 assert.equal((await request('usage/pulse',{method:'POST',...member})).status,200);
 const report=(await request('usage',admin)).body;const row=report.users.find(u=>u.id==='sgan');assert.equal(row.logins,1);assert.equal(row.seconds,15);assert.ok(row.lastSeen);
 assert.equal(JSON.stringify(report).includes(member.cookie.split('=')[1]),false);
 assert.equal((await request('board',member)).body.usage,undefined);
 const second=await request('login',{method:'POST',data:{email:'member@example.test',password}});
 await request('usage/pulse',{method:'POST',cookie:second.cookie,csrf:second.body.csrf});
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usage_ticks WHERE user_id=?').get('sgan').n,1);
 for(const type of ['Board meeting','Regional event'])assert.equal((await request('events',{method:'POST',...admin,data:{...event(),type}})).status,201);
});
