const HOST = 'multiverse-living-world.sulimps5.workers.dev';
const VERSION = 'V1.0.4';
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const OPTIONS = [
 ['✨ Новая реинкарнация','new'],
 ['🌐 Каталог миров','catalog'],
 ['🔒 Продолжить историю','continue'],
 ['🗄 Архив','archive'],
 ['⚙️ Настройки','settings'],
 ['👁 Администратор мультивселенной','admin'],
 ['📖 Руководство','help']
];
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
 const res=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});
 const data=await res.json();
 if(!res.ok||!data.ok) throw Error('Telegram API request failed: '+method);
 return data.result;
}
function menuText(){
 return '🌌 MULTIVERSE LIVING WORLD\n'+VERSION+' · Stable\n\n'+
 'Между мирами пробуждается пространство вне времени.\n\n'+
 'Главное меню\n\nМир: Не выбран\nПерсонаж: Не создан\nИгровое время: Не запущено\n\n◇ ТЕСТ ПОДКЛЮЧЕНИЯ · РЕЖИМ ОЖИДАНИЯ ◇';
}
async function showMenu(env,id){
 await telegram(env,'sendMessage',{chat_id:id,text:menuText(),reply_markup:{inline_keyboard:OPTIONS.map(([text,callback_data])=>[{text,callback_data}])}});
}
async function onUpdate(env,update){
 if(update.callback_query){
   const cb=update.callback_query;
   if(cb.message?.chat?.type!=='private')return;
   const known=OPTIONS.some(x=>x[1]===cb.data);
   await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id,text:cb.data==='continue'?'Нет активной истории':known?'Этот раздел подключим в следующем этапе.':'Недоступно',show_alert:false});
   return;
 }
 const msg=update.message;
 if(!msg||msg.chat?.type!=='private'||typeof msg.text!=='string')return;
 const command=msg.text.trim().split(/\s+/)[0];
 if(['/start','/menu'].includes(command))await showMenu(env,msg.chat.id);
 else if(command==='/version')await telegram(env,'sendMessage',{chat_id:msg.chat.id,text:VERSION+' · тест подключения'});
 else if(command==='/help')await telegram(env,'sendMessage',{chat_id:msg.chat.id,text:'Тест сервера. /menu — меню, /version — версия. История ещё не доступна.'});
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.hostname!==HOST)return plain('Not found',404);
  if(url.pathname==='/')return plain('MULTIVERSE LIVING WORLD '+VERSION+' | Тестовый сервер. История не запущена.');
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
   try{await onUpdate(env,await request.json());return plain('OK')}catch{return plain('Retry',502)}
  }
  return plain('Not found',404);
 }
};
