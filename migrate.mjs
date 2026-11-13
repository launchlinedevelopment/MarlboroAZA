import {openPostgres} from './postgres.mjs';
const db=await openPostgres({url:process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL,migrate:true});
await db.close();console.log('Boardroom schema and account positions are ready.');
