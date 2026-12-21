import {monitoredExternalBackup,backupHealth,retryScheduledBackup,alertBackupIssue} from './backup-health.js';
import {scheduledVersionAndMirror} from './independent-backup.js';
import { onGameUpdate, notifyReleases, VERSION } from './game.js';
const HOST = 'multiverse-living-world.sulimps5.workers.dev';
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const encoder = new TextEncoder();
async function digest(value) {
 return new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
}
async function matches(a,b) {
 const x=await digest(a), y=await digest(b);
 let diff=0; for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
 return diff===0;
}
async function webhookSecret(token) {
 return Array.from(await digest('multiverse:telegram:webhook:v1:'+token),v=>v.toString(16).padStart(2,'0')).join('');
}
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const plain=(s,status=200)=>new Response(s,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
const page=(body)=>new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Подключение Telegram</title><style>body{background:#111526;color:#e2e5ff;font:17px system-ui;padding:24px;max-width:550px;margin:auto}input,button{font:inherit;padding:12px;border-radius:10px;margin:8px 0;width:100%;box-sizing:border-box}button{background:#5d66bc;color:white;border:0}</style><h1>MULTIVERSE LIVING WORLD</h1>'+body+'</html>',{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
async function telegram(env,method,params) {
 const res=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',...(params instanceof FormData?{body:params}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(params)})});
 const data=await res.json();
 if(!res.ok||!data.ok) throw Error('Telegram API request failed: '+method);
 return data.result;
}
export default {
 async scheduled(controller,env){
  const t=controller.scheduledTime;
  const results=await Promise.allSettled([notifyReleases(env,telegram),
   retryScheduledBackup(()=>monitoredExternalBackup(env,t)),
   retryScheduledBackup(()=>scheduledVersionAndMirror(env,t))]);
  const issues=[];
  if(results[1].status==='rejected')issues.push('external');
  if(results[2].status==='rejected')issues.push('mirror');
  if(env.MLW_BACKUP_ALERTS==='enabled'){
   try{const health=await backupHealth(env);if(health.lastCompletedMissing)issues.push('gap');if(health.currentAttemptFailures)issues.push('retry')}catch{issues.push('health')}
   try{await alertBackupIssue(env,telegram,t,issues)}catch{console.warn('Synthetic backup alert not confirmed');}
  }
  if(results.some(x=>x.status==='rejected'))throw Error('Scheduled task failed; will retry on next trigger');
 },
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.hostname!==HOST)return plain('Not found',404);
  // Independent HTTP liveness probe; no bindings, tokens, game data or writes.
  if(url.pathname==='/healthz'){
   if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
   return plain(request.method==='HEAD'?null:'mlw-liveness-v1');
  }
  if(url.pathname==='/')return plain('MULTIVERSE LIVING WORLD '+VERSION+' | Анкета и серверная память. История не запущена.');
  if(url.pathname==='/setup'&&!env.SETUP_SECRET)return plain('Настройка закрыта.',404);
  if(url.pathname==='/setup'&&request.method==='GET'){
   return page('<p>Подключение Telegram. Введите только SETUP_SECRET, не токен BotFather.</p><form method="post" action="/setup"><input type="password" name="secret" required autocomplete="off" placeholder="SETUP_SECRET"><button type="submit">Подключить и проверить</button></form>');
  }
  if(url.pathname==='/setup'&&request.method==='POST'){
   if(!env.SETUP_SECRET||env.SETUP_SECRET.length<24||!env.TELEGRAM_BOT_TOKEN)return plain('Настройте секреты в Cloudflare.',503);
   let form;try{form=await request.formData()}catch{return plain('Invalid request',400);}
   const secret=form.get('secret');
   if(typeof secret!=='string'||!await matches(secret,env.SETUP_SECRET))return plain('Доступ запрещён.',403);
   let db='Не проверена',ai='Не проверен',tg='Ошибка подключения';
   try{const result=await env.DB.prepare('SELECT 1 AS ok').first();db=result?.ok===1?'OK':'Ошибка'}catch{db='Ошибка'}
   try{const result=await env.AI.run(MODEL,{prompt:'Reply with the word OK only.',max_tokens:12});ai=typeof result?.response==='string'&&result.response.trim()?'OK':'Ошибка: пустой ответ модели'}catch(error){const message=String(error?.message||'');const code=message.match(/\b(3036|3040|5028|5035|[45]\d{3})\b/)?.[1];ai='Ошибка Workers AI'+(code?' (код '+code+')':' — проверьте доступность модели и лимит')}
   try{
    const bot=await telegram(env,'getMe',{});
    if(bot.username?.toLowerCase()!=='multiverselivingworldbot')return plain('Токен относится к другому боту.',409);
    await telegram(env,'setWebhook',{url:'https://'+HOST+'/telegram',secret_token:await webhookSecret(env.TELEGRAM_BOT_TOKEN),allowed_updates:['message','callback_query']});
    const info=await telegram(env,'getWebhookInfo',{});
    tg=info.url==='https://'+HOST+'/telegram'?'OK':'Ошибка';
   }catch{}
   return plain('Telegram: '+tg+'\nDB: '+db+'\nAI: '+ai+'\nОткройте бота и отправьте /start. История не запущена.');
  }
  if(url.pathname==='/telegram'&&request.method==='POST'){
   if(!env.TELEGRAM_BOT_TOKEN)return plain('Not ready',503);
   const supplied=request.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
   if(!await matches(supplied,await webhookSecret(env.TELEGRAM_BOT_TOKEN)))return plain('Forbidden',403);
   try{await onGameUpdate(env,await request.json(),telegram);return plain('OK')}catch{return plain('Retry',502)}
  }
  return plain('Not found',404);
 }
};
