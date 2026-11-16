import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chapterDay,isOverdue,taskProgress,leaderboard,meetingReminders} from '../public/game.js';
const now=new Date('2026-11-16T20:00:00Z');
test('chapter deadlines use New York midnight, including travel across time zones',()=>{
 assert.equal(chapterDay(new Date('2026-11-17T04:59:00Z')),'2026-11-16');
 assert.equal(chapterDay(new Date('2026-11-17T05:00:00Z')),'2026-11-17');
 assert.equal(isOverdue({due:'2026-11-16',status:'In progress'},now),false);
 assert.equal(isOverdue({due:'2026-11-15',status:'Blocked'},now),true);
 assert.equal(isOverdue({due:'2026-11-15',status:'Done'},now),false);
});
test('completion rewards, rescue bonuses, legacy credit and reopen do not stack',()=>{
 const owner={id:'sgan',name:'Test Member',role:'S’gan'};
 const task={kind:'tasks',title:'Plan',ownerId:'sgan',due:'2026-11-16',status:'Done'};
 const complete=taskProgress(task,null,now);assert.equal(complete.completion.points,15);
 const edited=taskProgress({...task,due:'2099-01-01'},complete,new Date('2026-11-19T20:00:00Z'));assert.deepEqual(edited.completion,complete.completion);
 const reopened=taskProgress({...task,status:'In progress'},complete,now);assert.equal(leaderboard([owner],[reopened])[0].points,0);
 const redone=taskProgress(task,reopened,now);assert.equal(leaderboard([owner],[redone])[0].points,15);
 const stolen=taskProgress({...task,due:'2026-11-15'}, {...task,status:'In progress',claim:{by:'sgan',from:'godol',overdue:true}},now);
 assert.equal(stolen.completion.points,15);assert.equal(stolen.completion.rescue,true);
 assert.equal(leaderboard([owner],[{...task,completion:undefined}])[0].points,10);
 const reassigned=taskProgress({...task,ownerId:'godol'},complete,now);assert.equal(reassigned.completion.userId,'sgan');
});
test('meeting reminders cover 24 hours, urgency thresholds, RSVP and changed start times',()=>{
 const event={kind:'events',id:'meeting',type:'Board meeting',title:'Meeting',start:'2026-11-16T20:30:00Z',end:'2026-11-16T21:30:00Z'};
 const due=meetingReminders([event], 'sgan',now);assert.equal(due.length,1);assert.equal(due[0].minutes,30);assert.equal(due[0].window,'soon');
 assert.equal(meetingReminders([{...event,rsvp:{sgan:'Unavailable'}}],'sgan',now).length,0);
 assert.equal(meetingReminders([{...event,type:'Chapter event'}],'sgan',now).length,0);
 assert.equal(meetingReminders([{...event,start:'2026-11-18T20:30:00Z'}],'sgan',now).length,0);
 assert.equal(meetingReminders([{...event,start:'2026-11-16T19:00:00Z'}],'sgan',now).length,0);
 const changed=meetingReminders([{...event,start:'2026-11-16T20:45:00Z'}],'sgan',now)[0];assert.notEqual(changed.reminderKey,due[0].reminderKey);
});
