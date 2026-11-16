export const CHAPTER_ZONE='America/New_York';
export function chapterDay(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:CHAPTER_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=type=>parts.find(p=>p.type===type).value;
 return `${get('year')}-${get('month')}-${get('day')}`;
}
export const isOverdue=(task,now=new Date())=>!!task.due&&task.due<chapterDay(now)&&task.status!=='Done';
export function taskProgress(next,previous,now=new Date()){
 const claim=previous?.claim||null;
 const history=previous?.stealHistory||[];
 if(next.status!=='Done')return {...next,claim,stealHistory:history,completion:null};
 if(previous?.status==='Done')return {...next,claim,stealHistory:history,completion:previous.completion||{userId:previous.ownerId,points:10,onTime:false,rescue:false,at:previous.updatedAt||now.toISOString()}};
 const onTime=!!next.due&&chapterDay(now)<=next.due;
 const rescue=!!claim&&claim.by===next.ownerId&&claim.overdue;
 return {...next,claim,stealHistory:history,completion:{userId:next.ownerId,points:10+(onTime?5:0)+(rescue?5:0),onTime,rescue,at:now.toISOString()}};
}
export function leaderboard(users,records){
 const scores=new Map(users.filter(u=>u.name).map(u=>[u.id,{userId:u.id,name:u.name,role:u.role,points:0,completed:0,onTime:0,rescues:0}]));
 for(const task of records.filter(r=>r.kind==='tasks'&&r.status==='Done')){
 const credit=task.completion||{userId:task.ownerId,points:10};
 const score=scores.get(credit.userId);if(!score)continue;
 score.points+=credit.points;score.completed++;score.onTime+=credit.onTime?1:0;score.rescues+=credit.rescue?1:0;
 }
 const sorted=[...scores.values()].sort((a,b)=>b.points-a.points||b.completed-a.completed||a.name.localeCompare(b.name));
 return sorted.map((s,index)=>({...s,rank:s.points?sorted.findIndex(x=>x.points===s.points&&x.completed===s.completed)+1:null,level:Math.floor(s.points/50)+1,toNextLevel:50-(s.points%50)}));
}
export function meetingReminders(records,userId,now=new Date()){
 return records.filter(e=>e.kind==='events'&&['Board meeting','Chapter meeting'].includes(e.type)&&e.rsvp?.[userId]!=='Unavailable'&&Date.parse(e.end)>+now&&Date.parse(e.start)-now<=86400000&&Date.parse(e.start)-now>=-900000)
 .sort((a,b)=>a.start.localeCompare(b.start)).map(e=>{const minutes=Math.ceil((Date.parse(e.start)-now)/60000);return {...e,minutes,window:minutes<=15?'starting':minutes<=60?'soon':'today',reminderKey:`${e.id}:${e.start}:${minutes<=15?'starting':minutes<=60?'soon':'today'}`};});
}
