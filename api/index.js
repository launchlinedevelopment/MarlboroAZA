import {openPostgres} from '../postgres.mjs';
import {createApp} from '../server.mjs';
let initialized;
export default async function handler(req,res){
 try{
 if(!initialized)initialized=openPostgres().then(db=>createApp({db,production:true,origin:process.env.APP_ORIGIN||`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL||process.env.VERCEL_URL}`})).catch(e=>{initialized=null;throw e;});
 const app=await initialized;return await app.handler(req,res);
 }catch(e){console.error('Boardroom startup failed:',e.message);res.statusCode=503;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify({error:'The boardroom is temporarily unavailable. Please try again shortly.'}));}
}
