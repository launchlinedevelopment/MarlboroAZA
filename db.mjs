import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
export const slots = [
 ['godol','Godol','Seth Borenstein',null,1],
 ['sgan',"S’gan",null,null,0],['moreh','Moreh',null,null,0],['schli','Schli',null,null,0],
 ['mazkir','Mazkir',null,null,0],['gizbor','Gizbor',null,null,0],['mek','Mek',null,null,0],['achim','Achim',null,null,0],
 ['noah',"CCAZA S’gan / Focus Chapter",'Noah Alter',null,1],
 ['ethan','CCAZA Godol','Ethan Katz',null,1]
];
export const token = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');
export function passwordHash(password) { const salt = randomBytes(16).toString('hex'); return salt + ':' + scryptSync(password,salt,64).toString('hex'); }
export function passwordMatches(password, stored) { const [salt,key] = (stored || '0000000000000000:'+'0'.repeat(128)).split(':'); return timingSafeEqual(Buffer.from(key,'hex'),scryptSync(password,salt,64)); }
export function openDb(file = process.env.DB_PATH || './data/board.sqlite', adminEmails = {noah:process.env.NOAH_EMAIL,ethan:process.env.ETHAN_EMAIL,godol:process.env.SETH_EMAIL}) {
 if(file !== ':memory:') mkdirSync(dirname(resolve(file)),{recursive:true,mode:0o700});
 const db = new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,role TEXT NOT NULL,name TEXT,email TEXT UNIQUE,admin INTEGER NOT NULL DEFAULT 0,password TEXT);
 CREATE TABLE IF NOT EXISTS invites(digest TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL,version INTEGER NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset INTEGER NOT NULL);`);
 db.exec(`CREATE TABLE IF NOT EXISTS usage_visits(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),started INTEGER NOT NULL,last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage_ticks(user_id TEXT NOT NULL REFERENCES users(id),bucket INTEGER NOT NULL,visit_id TEXT NOT NULL,PRIMARY KEY(user_id,bucket));
`);
 const insert = db.prepare('INSERT OR IGNORE INTO users(id,role,name,email,admin) VALUES(?,?,?,?,?)');
 for(const row of slots) insert.run(...row);
 for(const [id,email] of Object.entries(adminEmails)){
  if(!email)continue;
  const normalized=email.trim().toLowerCase();
  if(!['noah','ethan','godol'].includes(id)||!/^\S+@\S+\.\S+$/.test(normalized))throw Error('Invalid admin email configuration');
  const existing=db.prepare('SELECT email FROM users WHERE id=?').get(id).email;
  if(existing&&existing!==normalized)throw Error('Admin email changed: migrate the existing identity deliberately before restarting');
  db.prepare('UPDATE users SET email=? WHERE id=? AND email IS NULL').run(normalized,id);
 }
 db.transaction=async fn=>{db.exec('BEGIN IMMEDIATE');try{const result=await fn(db);db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
 return db;
}
export function safeUser(u) { return {id:u.id,role:u.role,name:u.name,email:u.email,admin:!!u.admin,active:!!u.password}; }
export async function audit(db,actor,action,target){ await db.prepare('INSERT INTO audit(actor,action,target,at) VALUES(?,?,?,?)').run(actor,action,target,new Date().toISOString()); }
export async function makeInvite(db,id,name,email) {
 const raw=token();
 return db.transaction(async tx=>{
 const u=await tx.prepare('SELECT * FROM users WHERE id=?').get(id);
 if(!u)throw Error('Unknown board position');
 if(u.admin&&(name!==u.name||email!==u.email))throw Error('Named admin identities cannot be reassigned');
 if(!name?.trim()||name.length>100||typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email)||email.length>254)throw Error('Valid name and email required');
 await tx.prepare('UPDATE users SET name=?,email=? WHERE id=?').run(name.trim(),email.toLowerCase(),id);
 await tx.prepare('DELETE FROM invites WHERE user_id=?').run(id);
 if(u.email!==email.toLowerCase()){
 await tx.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
 await tx.prepare('UPDATE users SET password=NULL WHERE id=?').run(id);
 }
 await tx.prepare('INSERT INTO invites VALUES(?,?,?)').run(hash(raw),id,Date.now()+86400000);
 return raw;
 });
}
