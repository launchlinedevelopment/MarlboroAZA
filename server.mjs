import http from 'node:http';
import {chapterDay,isOverdue,taskProgress,leaderboard,meetingReminders} from './public/game.js';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {openDb,token,hash,passwordHash,passwordMatches,safeUser,audit,makeInvite} from './db.mjs';
const publicDir=fileURLToPath(new URL('./public/',import.meta.url));
const statuses=['Not started','In progress','Blocked','Done'];
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const clean=(value,max=300)=>typeof value==='string'?value.trim().slice(0,max):'';
const meetingTextLimits={agenda:10000,minutes:15000};
export function createApp({db=openDb(),origin=process.env.APP_ORIGIN||'http://localhost:3000',production=process.env.NODE_ENV==='production'}={}){
 if(production && !origin.startsWith('https://')) throw Error('Production APP_ORIGIN must use HTTPS');
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 async function limit(key,max){const now=Date.now();const row=await db.prepare(`INSERT INTO limits(key,count,reset) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN limits.reset<? THEN 1 ELSE limits.count+1 END, reset=CASE WHEN limits.reset<? THEN ? ELSE limits.reset END RETURNING count`).get(key,now+900000,now,now,now+900000);if(row.count>max)fail(429,'Too many attempts. Please wait 15 minutes.');}
 async function body(req){if(req.body!==undefined){let parsed=req.body;if(typeof parsed==='string'){if(Buffer.byteLength(parsed)>65536)fail(413,'Request too large');try{parsed=JSON.parse(parsed);}catch{fail(400,'Invalid JSON');}}if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Buffer.byteLength(JSON.stringify(parsed))>65536)fail(400,'Invalid request body');return parsed;}let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>65536) fail(413,'Request too large');}try{return JSON.parse(raw||'{}');}catch{fail(400,'Invalid JSON');}}
 async function session(req){ const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('aza_session='))?.slice(12); if(!raw)return null;return (await db.prepare('SELECT u.*,s.csrf,s.digest FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>?').get(hash(raw),Date.now())); }
 function record(row){return {...JSON.parse(row.body),id:row.id,kind:row.kind,version:row.version,updatedAt:row.updated_at};}
 async function validate(kind,b){
 const title=clean(b.title,200);if(!title)fail(400,'A title is required');
 if(kind==='tasks'){
 if(!(await db.prepare('SELECT id FROM users WHERE id=?').get(b.ownerId)))fail(400,'Choose a board position');
 if(!statuses.includes(b.status)||!['Normal','High','Urgent'].includes(b.priority))fail(400,'Invalid task status or priority');
 if(b.due&&(!/^\d{4}-\d{2}-\d{2}$/.test(b.due)||!Number.isFinite(Date.parse(b.due+'T12:00:00Z'))||new Date(b.due+'T12:00:00Z').toISOString().slice(0,10)!==b.due))fail(400,'Invalid due date');
 return {title,ownerId:b.ownerId,status:b.status,priority:b.priority,due:clean(b.due,10),notes:clean(b.notes,5000)};
 }
 if(kind==='events'){
 if(!['Board meeting','Chapter meeting','Chapter event','Regional event'].includes(b.type))fail(400,'Choose an event type');
 if(!Number.isFinite(Date.parse(b.start))||!Number.isFinite(Date.parse(b.end))||Date.parse(b.end)<=Date.parse(b.start))fail(400,'End time must be after start time');
 return {title,type:b.type,start:new Date(b.start).toISOString(),end:new Date(b.end).toISOString(),location:clean(b.location,300),agenda:clean(b.agenda,meetingTextLimits.agenda),minutes:clean(b.minutes,meetingTextLimits.minutes)};
 }
 if(kind==='announcements')return {title,text:clean(b.text,10000),pinned:!!b.pinned};
 fail(404,'Not found');
 }
 const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
 try {
 const url=new URL(req.url,'http://localhost');const path=url.pathname;
 if(!path.startsWith('/api/')){
 if(req.method!=='GET'&&req.method!=='HEAD')fail(405,'Method not allowed');
 const files={'/':['index.html','text/html; charset=utf-8'],'/game.js':['game.js','text/javascript; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/logo.jpeg':['logo.jpeg','image/jpeg']};
 const file=files[path];if(!file)fail(404,'Not found');res.writeHead(200,{'Content-Type':file[1]});res.end(req.method==='HEAD'?undefined:readFileSync(publicDir+file[0]));return;
 }
 if(!['GET','POST','PUT','DELETE'].includes(req.method))fail(405,'Method not allowed');
 if(req.method!=='GET' && req.headers.origin!==origin)fail(403,'Request origin is not allowed');
 if(path==='/api/health'&&req.method==='GET')return send(res,200,{ok:true});
 if(path==='/api/login'&&req.method==='POST'){
 const b=await body(req);const email=clean(b.email,254).toLowerCase();await limit('login-ip:'+(req.socket?.remoteAddress||'shared'),100);await limit('login:'+email,10);
 const u=(await db.prepare('SELECT * FROM users WHERE email=?').get(email));
 const valid=passwordMatches(typeof b.password==='string'?b.password.slice(0,256):'',u?.password);
 if(!u?.password||!valid)fail(401,'Email or password is incorrect, or your invitation has not been activated.');
 const raw=token(),csrf=token();(await db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(raw),u.id,csrf,Date.now()+43200000));
 (await db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()));(await db.prepare('DELETE FROM limits WHERE reset<?').run(Date.now()));
 await db.prepare('INSERT INTO usage_visits VALUES(?,?,?,?)').run(hash(raw),u.id,Date.now(),Date.now());
 res.setHeader('Set-Cookie',`aza_session=${raw}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${production?'; Secure':''}`);await audit(db,u.id,'login',u.id);return send(res,200,{user:safeUser(u),csrf});
 }
 if(path==='/api/activate'&&req.method==='POST'){
 await limit('activate:'+(req.socket?.remoteAddress||'shared'),30);const b=await body(req);
 if(typeof b.token!=='string'||typeof b.password!=='string'||b.password.length<12||b.password.length>256)fail(400,'Use a password between 12 and 256 characters.');
 await db.transaction(async tx=>{
 const i=await tx.prepare('DELETE FROM invites WHERE digest=? AND expires>? RETURNING user_id').get(hash(b.token),Date.now());
 if(!i)fail(400,'This invitation is invalid or expired. Ask an admin for a new link.');
 await tx.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash(b.password),i.user_id);
 await tx.prepare('DELETE FROM invites WHERE user_id=?').run(i.user_id);
 await tx.prepare('DELETE FROM sessions WHERE user_id=?').run(i.user_id);
 await audit(tx,i.user_id,'activate',i.user_id);
 });return send(res,200,{ok:true});
 }
 const u=await session(req);if(!u)fail(401,'Please sign in to continue.');
 if(req.method!=='GET'&&req.headers['x-csrf-token']!==u.csrf)fail(403,'Session verification failed. Refresh and try again.');
 if(path==='/api/usage/pulse'&&req.method==='POST'){
 const now=Date.now(),bucket=Math.floor(now/15000);
 await db.prepare('INSERT INTO usage_visits VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_seen=?').run(u.digest,u.id,now,now,now);
 await db.prepare('INSERT INTO usage_ticks VALUES(?,?,?) ON CONFLICT(user_id,bucket) DO NOTHING').run(u.id,bucket,u.digest);
 return send(res,200,{ok:true});
 }
 if(path==='/api/usage'&&req.method==='GET'){
 if(!u.admin)fail(403,'Only admins can view website usage');
 const day=chapterDay(),d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));const week=d.toISOString().slice(0,10);
 const visits=await db.prepare('SELECT * FROM usage_visits ORDER BY started DESC').all();
 const ticks=await db.prepare('SELECT * FROM usage_ticks WHERE bucket>=?').all(Math.floor(Date.parse(week+'T00:00:00Z')/15000));
 const inWeek=ms=>chapterDay(Number(ms))>=week;
 const weeklyVisits=visits.filter(v=>inWeek(v.started));const weeklyTicks=ticks.filter(t=>inWeek(Number(t.bucket)*15000));
 const users=(await db.prepare('SELECT * FROM users').all()).map(p=>({id:p.id,name:p.name,role:p.role,logins:weeklyVisits.filter(v=>v.user_id===p.id).length,seconds:weeklyTicks.filter(t=>t.user_id===p.id).length*15,lastSeen:visits.find(v=>v.user_id===p.id)?.last_seen||null}));
 const recent=visits.slice(0,100).map(v=>({userId:v.user_id,started:Number(v.started),lastSeen:Number(v.last_seen),seconds:weeklyTicks.filter(t=>t.visit_id===v.id).length*15}));
 return send(res,200,{week,users,visits:recent});
 }
 if(path==='/api/me'&&req.method==='GET')return send(res,200,{user:safeUser(u),csrf:u.csrf});
 if(path==='/api/logout'&&req.method==='POST'){(await db.prepare('DELETE FROM sessions WHERE digest=?').run(u.digest));res.setHeader('Set-Cookie',`aza_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${production?'; Secure':''}`);return send(res,200,{ok:true});}
 if(path==='/api/board'&&req.method==='GET'){
 const users=(await db.prepare('SELECT * FROM users').all()).map(x=>{const safe=safeUser(x);if(!u.admin)delete safe.email;return safe;});
 const allRecords=(await db.prepare('SELECT * FROM records ORDER BY updated_at DESC').all()).map(record);
 return send(res,200,{users,records:allRecords,game:{leaderboard:leaderboard(users,allRecords),chapterDay:chapterDay()},reminders:meetingReminders(allRecords,u.id),audit:u.admin?(await db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 40').all()):[]});
 }
 if(path==='/api/invite'&&req.method==='POST'){
 if(!u.admin)fail(403,'Only admins can manage accounts');const b=await body(req);let raw;try{raw=await makeInvite(db,b.id,clean(b.name,100),clean(b.email,254).toLowerCase());}catch(e){fail(400,e.message);}await audit(db,u.id,'invite',b.id);return send(res,201,{url:`${origin}/#invite=${raw}`,expiresIn:'24 hours'});
 }
 const match=path.match(/^\/api\/(tasks|events|announcements)(?:\/([a-zA-Z0-9-]+)(?:\/(attendance|rsvp|steal|agenda|minutes))?)?$/);
 if(!match)fail(404,'Not found');const [,kind,id,sub]=match;
 const row=id?(await db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind)):null;
 if(id&&!row)fail(404,'Item not found');const old=row?record(row):null;
 if(sub==='steal'){
 if(kind!=='tasks'||req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req);
 if(b.version!==old.version)fail(409,'Someone updated this task. Refresh before stealing it.');
 if(old.status==='Done')fail(400,'Completed tasks cannot be stolen.');
 if(old.ownerId===u.id)fail(400,'You already own this task.');
 const claim={by:u.id,from:old.ownerId,at:new Date().toISOString(),overdue:isOverdue(old)};
 const next={...old,ownerId:u.id,claim,completion:null,stealHistory:[...(old.stealHistory||[]),claim].slice(-50)};
 const result=await db.prepare('UPDATE records SET body=?,version=version+1,updated_at=? WHERE id=? AND version=?').run(JSON.stringify(next),claim.at,id,old.version);
 if(!result.changes)fail(409,'Someone else claimed or updated this task first. Refresh and try another.');
 await audit(db,u.id,'steal task from '+old.ownerId,id);
 return send(res,200,{ok:true,ownerId:u.id});
 }
 if(sub==='agenda'||sub==='minutes'){
 if(kind!=='events'||req.method!=='POST')fail(405,'Method not allowed');
 if(!u.admin)fail(403,'Only admins can edit the agenda or minutes.');
 const {text,version}=(await body(req))??{};
 if(typeof text!=='string')fail(400,'Enter text or submit an empty value to clear it.');
 if(version!==old.version)fail(409,'The event changed while saving. Try again.');
 const next={...JSON.parse(row.body),[sub]:clean(text,meetingTextLimits[sub])};
 const updated=await db.prepare('UPDATE records SET body=?,version=version+1,updated_at=? WHERE id=? AND version=? RETURNING *').get(JSON.stringify(next),new Date().toISOString(),id,old.version);
 if(!updated)fail(409,'The event changed while saving. Try again.');
 await audit(db,u.id,'update '+sub,id);
 return send(res,200,{event:record(updated)});
 }
 if(sub){
 if(kind!=='events'||req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req);if(b.version!==old.version)fail(409,'This meeting changed. Refresh and try again.');
 const userId=sub==='rsvp'?u.id:b.userId;
 if(!(await db.prepare('SELECT id FROM users WHERE id=?').get(userId)))fail(400,'Unknown person');
 if(sub==='attendance'&&!u.admin)fail(403,'Only admins can record attendance');
 if(!((sub==='rsvp'?['Going','Maybe','Unavailable']:['Present','Absent','Excused','Unmarked']).includes(b.status)))fail(400,'Invalid response');
 const next={...old,[sub]:{...(old[sub]||{}),[userId]:b.status}};
 const result=(await db.prepare('UPDATE records SET body=?,version=version+1,updated_at=? WHERE id=? AND version=?').run(JSON.stringify(next),new Date().toISOString(),id,old.version));
 if(!result.changes)fail(409,'This meeting changed. Refresh and try again.');await audit(db,u.id,sub,id);return send(res,200,{ok:true});
 }
 const allowed=kind==='tasks'?(u.admin||old?.ownerId===u.id):!!u.admin;
 if(req.method==='POST'&&!id){
 const b=await body(req);if(!(u.admin||(kind==='tasks'&&b.ownerId===u.id)))fail(403,'You can create tasks for your own position.');let next=await validate(kind,b);if(kind==='tasks')next=taskProgress(next,null);const rid=randomUUID();(await db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?)').run(rid,kind,JSON.stringify(next),1,u.id,new Date().toISOString()));await audit(db,u.id,'create '+kind,rid);return send(res,201,{id:rid});
 }
 if(!allowed)fail(403,'You can edit your own tasks. Meeting and announcement changes require an admin.');
 if(req.method==='PUT'&&id){const b=await body(req);if(b.version!==old.version)fail(409,'Someone updated this item. Refresh and try again.');let next=await validate(kind,b);if(kind==='tasks'&&!u.admin&&next.ownerId!==u.id)fail(403,'Only admins can reassign tasks');if(kind==='tasks')next=taskProgress(next,old);if(kind==='events'){next.attendance=old.attendance||{};next.rsvp=old.rsvp||{};}const result=(await db.prepare('UPDATE records SET body=?,version=version+1,updated_at=? WHERE id=? AND version=?').run(JSON.stringify(next),new Date().toISOString(),id,old.version));if(!result.changes)fail(409,'Item changed. Refresh and try again.');await audit(db,u.id,'update '+kind,id);return send(res,200,{ok:true,pointsAwarded:kind==='tasks'&&next.status==='Done'&&old.status!=='Done'?next.completion.points:0});}
 if(req.method==='DELETE'&&id){if(!u.admin)fail(403,'Only admins can delete items');const b=await body(req);const result=(await db.prepare('DELETE FROM records WHERE id=? AND version=?').run(id,b.version));if(!result.changes)fail(409,'Item changed. Refresh and try again.');await audit(db,u.id,'delete '+kind,id);return send(res,200,{ok:true});}
 fail(405,'Method not allowed');
 }catch(e){if(!e.status)console.error('Request failed:',e.message);send(res,e.status||500,{error:e.status?e.message:'Something went wrong. Please try again.'});}
 });
 return {server,db,handler:server.listeners('request')[0]};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const db=process.env.DATABASE_URL?await (await import('./postgres.mjs')).openPostgres():process.env.NODE_ENV==='production'?(()=>{throw Error('Production requires DATABASE_URL');})():openDb();const {server}=createApp({db});const port=Number(process.env.PORT||3000);server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Marlboro AZA Boardroom: http://localhost:${port}`));}
