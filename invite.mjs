import {openDb,makeInvite,audit} from './db.mjs';
const [id] = process.argv.slice(2);
const origin=process.env.APP_ORIGIN;
if(!origin || !['noah','ethan','godol'].includes(id)) { console.error('Set APP_ORIGIN and run npm run invite -- noah (or ethan, godol). Send each private link only to its named recipient.'); process.exit(1); }
const db=process.env.DATABASE_URL?await (await import('./postgres.mjs')).openPostgres():openDb(); const u=await db.prepare('SELECT * FROM users WHERE id=?').get(id);
if(!u.email){console.error('Configure the named admin email in the private environment before generating an invitation.');await db.close();process.exit(1);}
const raw=await makeInvite(db,id,u.name,u.email); await audit(db,'operator','invite',id);
console.log(`Private setup link for ${u.name} <${u.email}> (expires in 24 hours):\n${origin}/#invite=${raw}`); await db.close();
