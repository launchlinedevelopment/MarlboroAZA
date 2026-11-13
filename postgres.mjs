import pg from 'pg';
import {attachDatabasePool} from '@vercel/functions';
import {readFileSync} from 'node:fs';
import {slots} from './db.mjs';
function adapter(executor){
 const query=(sql,params=[])=>{let index=0;return executor.query(sql.replace(/\?/g,()=>'$'+(++index)),params);};
 const db={
 prepare(sql){return {get:async(...p)=>(await query(sql,p)).rows[0],all:async(...p)=>(await query(sql,p)).rows,run:async(...p)=>({changes:(await query(sql,p)).rowCount})};},
 exec:sql=>executor.query(sql),
 async transaction(fn){const client=await executor.connect();try{await client.query('BEGIN');const result=await fn(adapter(client));await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}},
 close:()=>executor.end()
 };return db;
}
export async function openPostgres({url=process.env.DATABASE_URL,migrate=false,seed=true}={}){
 if(!url)throw Error('DATABASE_URL is required for Vercel and production');
 const connection=new URL(url);if(!['localhost','127.0.0.1'].includes(connection.hostname))connection.searchParams.set('sslmode','verify-full');
 const pool=new pg.Pool({connectionString:connection.toString(),max:3,idleTimeoutMillis:5000,connectionTimeoutMillis:15000,allowExitOnIdle:true});
 if(process.env.VERCEL)attachDatabasePool(pool);
 pool.on('error',()=>console.error('Database connection interrupted'));
 const db=adapter(pool);
 try{
 if(migrate)await db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 if(seed){for(const row of slots)await db.prepare('INSERT INTO users(id,role,name,email,admin) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(...row);
 const emails={noah:process.env.NOAH_EMAIL,ethan:process.env.ETHAN_EMAIL,godol:process.env.SETH_EMAIL};
 for(const [id,email] of Object.entries(emails)){if(!email)continue;const normalized=email.trim().toLowerCase();if(!/^\S+@\S+\.\S+$/.test(normalized))throw Error('Invalid admin email configuration');const u=await db.prepare('SELECT email FROM users WHERE id=?').get(id);if(u.email&&u.email!==normalized)throw Error('Admin email changed; migrate the identity deliberately');await db.prepare('UPDATE users SET email=? WHERE id=? AND email IS NULL').run(normalized,id);}}
 return db;
 }catch(e){await pool.end();throw e;}
}
