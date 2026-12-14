import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
import { stableStatus, installedStableStatus } from './game.js';
import bundledStable from './stable-bundle.js';
import fs from 'node:fs';

function d1(){
 const sql=new DatabaseSync(':memory:');
 return {sql,prepare(q){let args=[];return {bind(...v){args=v;return this},async run(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}}},async first(){return sql.prepare(q).get(...args)}}}};
}
test('secure setup; consent, profile, snapshots, isolation, deletion, and no automatic story',async()=>{
 const root='https://multiverse-living-world.sulimps5.workers.dev', DB=d1();
 const env={TELEGRAM_BOT_TOKEN:'synthetic-test-token',SETUP_SECRET:'synthetic-test-only-secret-123456789', DB, AI:{run:async()=>({response:'OK'})}};
 const log=[],oldFetch=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{
  if(url.startsWith('https://raw.githubusercontent.com/')){
   const base=fs.existsSync('../releases/v1.0.4/engine.md')?'..':'../../ui-release/multiverse-living-world-engine';
   return new Response(fs.readFileSync(base+'/'+url.split('/main/')[1]));
  }
  const method=url.split('/').pop();
  const params=opts.body instanceof FormData?opts.body:JSON.parse(opts.body);
  log.push([method,params]);
  return Response.json({ok:true,result:method==='getMe'?{username:'MultiverseLivingWorldBot'}:method==='getWebhookInfo'?{url:root+'/telegram'}:true});
 };
 try{
  assert.equal((await worker.fetch(new Request(root+'/telegram',{method:'POST'}),env)).status,403);
  assert.equal((await worker.fetch(new Request(root+'/setup',{method:'POST',body:new URLSearchParams({secret:'wrong'})}),env)).status,403);
  const setup=await worker.fetch(new Request(root+'/setup',{method:'POST',body:new URLSearchParams({secret:env.SETUP_SECRET})}),env);
  assert.match(await setup.text(),/Telegram: OK\nDB: OK\nAI: OK/);
  const hook=log.find(x=>x[0]==='setWebhook')[1];
  assert.equal(hook.secret_token.length,64);
  delete env.SETUP_SECRET;
  assert.equal((await worker.fetch(new Request(root+'/setup'),env)).status,404);
  let seq=0;
  const last=()=>log.filter(x=>x[0]==='sendMessage').at(-1)?.[1];
  const state=id=>DB.sql.prepare('SELECT * FROM mlw_players_v1 WHERE telegram_id=?').get(String(id));
  const row=id=>JSON.parse(state(id).state);
  const payload=async(update)=>{const r=await worker.fetch(new Request(root+'/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({update_id:++seq,...update})}),env);assert.equal(r.status,200);return r};
  const msg=(id,text)=>payload({message:{chat:{type:'private',id},from:{id},text}});
  const click=(id,data)=>payload({callback_query:{id:'test'+seq,from:{id},message:{chat:{type:'private',id}},data}});
  const button=(prefix)=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
  await msg(123,'/start');assert.match(last().text,/Согласие|согласие/);assert.equal(state(123),undefined);
  await msg(124,'/start');assert.equal(state(124),undefined);
  await click(123,'consent~0');assert.ok(state(123));assert.equal(state(124),undefined);
  await click(123,button('source_yes'));
  assert.equal(row(123).sourceConsent,true);
  assert.match(last().text,/Источник GitHub: ✅ Разрешён/);
  assert.match(last().text,/целостность проверена/);
  assert.equal(last().reply_markup.inline_keyboard.flat().some(b=>b.callback_data.startsWith('source_yes~')),false);
  assert.match(last().text,/Режим: Автоматический/);
  await click(123,button('mode:manual'));assert.match(last().text,/Режим: Ручной/);
  await click(123,button('mode:auto'));assert.match(last().text,/Режим: Автоматический/);
  await click(123,button('update'));assert.match(last().text,/целостность проверена/);

  await click(123,button('menu'));assert.equal(last().reply_markup.inline_keyboard.length,7);assert.match(last().text,/РЕЖИМ ОЖИДАНИЯ/);
  const stale=button('new');await click(123,stale);
  await msg(123,'Алекс | 16');assert.equal(row(123).section,0);
  await msg(123,'Алекс | 21 | Характер спокойный');assert.equal(row(123).section,1);
  await click(123,stale);assert.match(last().text,/устарело/);assert.equal(row(123).section,1);
  await msg(123,'Оригинальный мир | академия');assert.equal(row(123).section,2);
  for(let n=2;n<8;n++)await click(123,button('skip_section'));
  assert.match(last().text,/ПРОФИЛЬ ПЕРСОНАЖА/);
  await click(123,button('confirm_profile'));assert.equal(row(123).confirmed,true);assert.match(last().text,/запуск истории пока недоступны/);
  await msg(123,'/save');assert.equal(row(123).saves.length,1);
  await msg(123,'/export');const exportForm=log.at(-1)[1];assert.equal(exportForm.get('chat_id'),'123');assert.equal(JSON.parse(await exportForm.get('document').text()).profile[0],'Алекс | 21 | Характер спокойный');
  await click(124,'consent~0');assert.equal(row(124).profile[0],null);
  await msg(124,'/profile');assert.doesNotMatch(last().text,/Алекс/);
  await msg(123,'/settings');await click(123,button('pref:language'));await msg(123,'Українська');assert.equal(row(123).settings.language,'Русский');await click(123,button('pref_confirm'));assert.equal(row(123).settings.language,'Українська');
  await msg(123,'/delete_data');await click(123,button('delete_confirm'));await click(123,button('delete_execute'));assert.equal(state(123),undefined);assert.ok(state(124));
  await msg(123,'/start');assert.equal(state(123),undefined);
  assert.equal((await worker.fetch(new Request('https://untrusted.example/setup'),env)).status,404);
 }finally{globalThis.fetch=oldFetch;DB.sql.close()}
});
test('Stable rejects unavailable or unsupported releases; never applies unknown version',async()=>{
 const old=globalThis.fetch;
 try{
  globalThis.fetch=async()=>{throw Error('offline')};assert.match(await stableStatus(),/целостность установленного пакета проверена/);
  globalThis.fetch=async()=>Response.json({engine_id:'multiverse-living-world-engine',channel:'stable',version:'1.0.5'});assert.match(await stableStatus(),/не поддержан/);
  globalThis.fetch=async()=>Response.json({engine_id:'multiverse-living-world-engine',channel:'stable',version:'1.0.4'});assert.match(await stableStatus(),/Конфликт/);
 }finally{globalThis.fetch=old}
});
test('Stable verifies real release bytes and rejects changed content',async()=>{
 const base=fs.existsSync('../releases/v1.0.4/engine.md')?'..':'../../ui-release/multiverse-living-world-engine';
 const old=globalThis.fetch;
 let tamper=false;
 try{
  globalThis.fetch=async(url)=>{
   const path=url.split('/main/')[1];
   let body=fs.readFileSync(base+'/'+path);
   if(tamper&&path.endsWith('engine.md'))body=Buffer.concat([body,Buffer.from('changed')]);
   return new Response(body);
  };
  assert.match(await stableStatus(),/целостность проверена/);
  tamper=true;assert.match(await stableStatus(),/Ошибка целостности/);
 }finally{globalThis.fetch=old}
});

test('Stable falls back to the same public GitHub repo without credentials and reports transport failures',async()=>{
 const base=fs.existsSync('../releases/v1.0.4/engine.md')?'..':'../../ui-release/multiverse-living-world-engine';
 const old=globalThis.fetch;
 let calls=0;
 try{
  globalThis.fetch=async(url,opts)=>{
   if(url.startsWith('https://raw.githubusercontent.com/'))return new Response('',{status:503});
   assert.ok(url.startsWith('https://api.github.com/repos/neshta000-dot/multiverse-living-world-engine/contents/'));
   assert.equal(opts.redirect,'error');
   assert.equal(opts.headers.Accept,'application/vnd.github.raw+json');
   assert.equal(opts.headers.Authorization,undefined);
   calls++;
   return new Response(fs.readFileSync(base+'/'+url.split('/contents/')[1].split('?')[0]));
  };
  assert.match(await stableStatus(),/целостность проверена/);
  assert.equal(calls,3);
  globalThis.fetch=async(url)=>new Response('',{status:url.includes('raw.githubusercontent.com')?404:403});
  assert.match(await stableStatus(),/Проверка более новых версий через GitHub сейчас недоступна/);
  globalThis.fetch=async()=>new Response('not json');
  assert.match(await stableStatus(),/Не удалось обработать файлы Stable/);
 }finally{globalThis.fetch=old}
});

test('bundled Stable independently verifies installed bytes without claiming current remote version',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('not available')};
 try{
  const result=await stableStatus();
  assert.match(result,/целостность установленного пакета проверена/);
  assert.match(result,/Проверка более новых версий через GitHub сейчас недоступна/);
  assert.doesNotMatch(result,/актуальная версия/);
  const tamper={...bundledStable,rules:Buffer.from('tampered').toString('base64')};
  assert.match(await installedStableStatus(tamper),/Ошибка целостности/);
  const manifest=JSON.parse(Buffer.from(bundledStable.manifest,'base64'));
  manifest.core_lock=false;
  assert.match(await installedStableStatus({...bundledStable,manifest:Buffer.from(JSON.stringify(manifest)).toString('base64')}),/Конфликт встроенного манифеста/);
 }finally{globalThis.fetch=old}
});
