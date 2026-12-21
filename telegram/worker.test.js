import {preflight,sheet,advisoryAI} from './preflight.js';
import {newMemory,indexProfile,appendRecord,records,publicMemory,setNpcKnowledge,npcContext,recordTurn,markCheckpoint} from './memory.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
import { stableStatus, installedStableStatus, onGameUpdate, notifyReleases } from './game.js';
import { RELEASE,migrationDecision,migratePlayer } from './release-policy.js';
import bundledStable from './stable-bundle.js';
import fs from 'node:fs';

function d1(){
 const sql=new DatabaseSync(':memory:');
 return {sql,async batch(statements){sql.exec('BEGIN');try{const out=statements.map(x=>x.runSync());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}},prepare(q){let args=[];return {bind(...v){args=v;return this},runSync(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}}},async run(){return this.runSync()},async first(){return sql.prepare(q).get(...args)},async all(){return {results:sql.prepare(q).all(...args)}}}}};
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
  await msg(123,'/memory');assert.match(last().text,/Факты анкеты: 2/);assert.equal(row(123).memory.significant_turns,0);
  await msg(123,'/save');assert.equal(row(123).saves.length,0);await click(123,button('save_full'));assert.equal(row(123).saves.length,1);assert.deepEqual(row(123).saves[0].memory,row(123).memory);
  await msg(123,'/checkpoint');await click(123,button('checkpoint_full'));assert.equal(row(123).memory.checkpoints.length,1);assert.equal(row(123).memory.significant_turns,0);
  await msg(123,'/export');await click(123,button('export_public'));const exportForm=log.at(-1)[1];assert.equal(exportForm.get('chat_id'),'123');assert.equal(JSON.parse(await exportForm.get('document').text()).profile[0],'Алекс | 21 | Характер спокойный');
  await click(124,'consent~0');assert.equal(row(124).profile[0],null);
  await msg(124,'/memory');assert.match(last().text,/Факты анкеты: 0/);await msg(124,'/profile');assert.doesNotMatch(last().text,/Алекс/);
  await msg(123,'/settings');await click(123,button('pref:language'));await msg(123,'Українська');assert.equal(row(123).settings.language,'Русский');await click(123,button('pref_confirm'));assert.equal(row(123).settings.language,'Українська');
  await msg(123,'/saves');await click(123,button('load:0'));await click(123,button('restore:0'));assert.equal(row(123).confirmed,true);assert.equal(row(123).settings.language,'Русский');assert.equal(row(123).memory.checkpoints.length,0);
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

const future=(kind='compatible')=>({...RELEASE,version:'1.0.5',type:kind==='major'?'MAJOR':'PATCH',sequence:6,transitions:[{from:'1.0.4',fromSchema:1,kind,requiresConsent:false}]});
function player(extra={}){
 return {schema:1,engine:'V1.0.4',consentAt:'2026-12-14',session:'a1234567890b',screen:'menu',section:1,profile:['Алекс | 21','Оригинальный мир',null,null,null,null,null,null],settings:{language:'Русский'},confirmed:true,updateMode:'auto',sourceConsent:true,saves:[{at:'2026-12-14',profile:['Алекс | 21','Оригинальный мир'],settings:{language:'Русский'},section:1,engine:'V1.0.4'}],lastUpdate:null,migrationBackups:[],...extra};
}
test('reviewed migrations: modes, mandatory consent, backup limit, no downgrade or unsupported schema',()=>{
 const s=player();
 assert.equal(migrationDecision(s,future()),'auto');
 assert.equal(migrationDecision(player({updateMode:'semi'}),future()),'confirm');
 assert.equal(migrationDecision(player({updateMode:'manual'}),future()),'deferred');
 assert.equal(migrationDecision(player({updateMode:'manual'}),future(),true),'confirm');
 assert.equal(migrationDecision(s,future('major')),'confirm');
 assert.equal(migrationDecision(s,{...future(),transitions:[{...future().transitions[0],requiresConsent:true}]}),'confirm');
 assert.equal(migrationDecision(player({sourceConsent:false}),future()),'source');
 assert.equal(migrationDecision(player({schema:2}),future()),'unsupported');
 assert.equal(migrationDecision(player({engine:'V2.0.0'}),future()),'unsupported');
 assert.equal(migrationDecision(s,{...future(),transitions:[]}), 'unsupported');
 assert.throws(()=>migratePlayer(s,future('major')),/not authorized/);
 const migrated=migratePlayer(s,future());
 assert.equal(migrated.engine,'V1.0.5');
 assert.deepEqual(migrated.profile,s.profile);
 assert.deepEqual(migrated.settings,s.settings);
 assert.deepEqual(migrated.saves,s.saves);
 assert.equal(migrated.migrationBackups.length,1);
 assert.equal(migrated.migrationBackups[0].state.engine,'V1.0.4');
 assert.deepEqual(migrated.migrationBackups[0].state.saves,s.saves);
 assert.equal(migrated.migrationBackups[0].state.session,undefined);
 assert.equal(migratePlayer(s,future('major'),true).engine,'V1.0.5');
 assert.throws(()=>migratePlayer(player({migrationBackups:Array(5).fill({})}),future()),/Backup limit/);
});
test('Telegram migration integration: auto, major confirm, stale target, manual, backup and opt-in push',async()=>{
 const DB=d1(),env={DB,TELEGRAM_BOT_TOKEN:'synthetic-test-token'},log=[];
 const tg=async(_e,method,body)=>{log.push({method,body});return true};
 const seed=(id,s)=>DB.sql.prepare('INSERT INTO mlw_players_v1 (telegram_id,rev,state) VALUES (?,1,?)').run(String(id),JSON.stringify(s));
 const row=id=>DB.sql.prepare('SELECT rev,state FROM mlw_players_v1 WHERE telegram_id=?').get(String(id));
 const state=id=>JSON.parse(row(id).state);
 let seq=10;
 const invoke=(id,update,release,valid=true)=>onGameUpdate(env,{update_id:++seq,...update},tg,{release,verifyPackage:async()=>valid});
 const msg=(id,text,release,valid)=>invoke(id,{message:{from:{id},chat:{id,type:'private'},text}},release,valid);
 const click=(id,data,release,valid)=>invoke(id,{callback_query:{id:'test'+seq,from:{id},message:{chat:{id,type:'private'}},data}},release,valid);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE IF NOT EXISTS mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  seed(1,player());seed(2,player());seed(3,player({updateMode:'manual'}));seed(4,player());
  seed(5,player({releaseNotifications:true}));seed(6,player({releaseNotifications:false}));seed(7,player({releaseNotifications:true,sourceConsent:false}));
  await msg(1,'/menu',future());
  assert.match(last().text,/Резервная копия создана/);assert.equal(state(1).engine,'V1.0.5');
  assert.equal(state(1).migrationBackups.length,1);assert.equal(state(2).engine,'V1.0.4');
  await msg(2,'/menu',future('major'));assert.match(last().text,/Крупное обновление требует подтверждения/);
  assert.equal(state(2).engine,'V1.0.4');const approve=button('apply_update:1.0.5');
  await click(2,approve.replace('1.0.5','1.0.6'),future('major'));assert.match(last().text,/устарело/);assert.equal(state(2).engine,'V1.0.4');
  await click(2,approve,future('major'));assert.equal(state(2).engine,'V1.0.5');assert.equal(state(2).migrationBackups.length,1);
  await click(2,approve,future('major'));assert.equal(state(2).migrationBackups.length,1);
  await msg(3,'/new',future());assert.match(last().text,/ручной режим/);assert.equal(state(3).engine,'V1.0.4');
  await msg(3,'/update',future());await click(3,button('apply_update:1.0.5'),future());assert.equal(state(3).engine,'V1.0.5');
  await msg(4,'/menu',future(),false);assert.match(last().text,/пакет не проверен/);assert.equal(state(4).engine,'V1.0.4');
  log.length=0;await notifyReleases(env,tg,{release:future(),channel:{version:'1.0.5'},verifyPackage:async()=>true});
  assert.deepEqual(log.filter(x=>x.method==='sendMessage').map(x=>x.body.chat_id),[5]);
  await notifyReleases(env,tg,{release:future(),channel:{version:'1.0.5'},verifyPackage:async()=>true});
  assert.equal(log.length,1);
  assert.equal(state(5).engine,'V1.0.4');assert.equal(state(6).notifiedVersion,undefined);
  await msg(5,'/update-settings',RELEASE);await click(5,button('notify_toggle'),RELEASE);
  assert.equal(state(5).releaseNotifications,false);
  await msg(1,'/archive',future());await click(1,button('prune_backup'),future());
  await click(1,button('prune_backup_confirm'),future());assert.equal(state(1).migrationBackups.length,0);assert.equal(state(1).saves.length,1);
 }finally{DB.sql.close()}
});

test('structured memory: versioned facts, privacy, isolated NPC knowledge, lossless archive and checkpoint threshold',()=>{
 let m=indexProfile(newMemory(),['A | 21','World']);
 m=indexProfile(m,['B | 21','World']);
 assert.equal(m.facts.length,3);assert.equal(m.facts.at(-1).version,2);assert.equal(m.significant_turns,0);
 const rec=(id,text,visibility='player',refs=[])=>({id,version:1,game_time:null,text,status:'observed',visibility,refs});
 m=appendRecord(m,'hidden_records',rec('secret','secret contents','hidden'));
 m=appendRecord(m,'world_memory',rec('visible','known world','player',['secret']));
 m=setNpcKnowledge(m,'npc_A',['secret']);m=setNpcKnowledge(m,'npc_B',['visible']);
 assert.equal(npcContext(m,'npc_A')[0].text,'secret contents');assert.equal(npcContext(m,'npc_B')[0].id,'visible');assert.deepEqual(npcContext(m,'unknown'),[]);
 const pub=JSON.stringify(publicMemory(m));assert.doesNotMatch(pub,/secret contents|npc_A|"secret"/);assert.match(pub,/known world/);
 assert.throws(()=>appendRecord(m,'facts',rec('secret','public')),/version or reference/);
 assert.throws(()=>appendRecord(m,'recent',rec('x','x','player',['missing'])),/version or reference/);
 assert.throws(()=>recordTurn({memory:m},[],{gameTime:'1'}),/No active story/);
 let due;
 for(let i=1;i<=32;i++){
  const t=recordTurn({storyStatus:'active',story_id:'synthetic',memory:m},[{layer:'recent',record:rec('E'+i,'test event')}],{gameTime:'synthetic '+i});
  m=t.memory;due=t.checkpointDue;
  if(i===11)assert.deepEqual(due,[]);
  if(i===12)assert.deepEqual(due,['12 significant turns']);
 }
 assert.equal(m.significant_turns,32);assert.equal(m.recent.length,24);assert.equal(m.archive.flatMap(x=>x.records).length,8);
 assert.equal(m.last_checkpoint_turn,0);m=markCheckpoint(m,due);assert.equal(m.last_checkpoint_turn,32);assert.equal(m.checkpoints[0].complete,true);
});

test('pregame worksheet: no invented values, hard cross-world conflict and energy mismatch',()=>{
 const profile=['Test | 21','Original world\nЭнергия мира: мана\nЗаконы мира: смертность',null,'Способности: свет\nЭнергия: ки\nСила: высокая\nИнвентарь: сумка\nПереходы между мирами: да'];
 const p=preflight(profile);
 assert.equal(p.status,'blocked');assert.match(p.issues.join(' '),/Переходы между мирами/);
 assert.match(p.questions.join(' '),/Энергии персонажа и мира различаются/);
 assert.equal(p.sheet.attributes.Сила,'высокая');assert.equal(p.sheet.attributes.Скорость,null);assert.deepEqual(p.sheet.inventory,['сумка']);
 assert.equal(preflight(['Test | 21','World']).status,'unverified');
 assert.equal(preflight(['Test | 17','World']).status,'blocked');
});
test('AI advisory is opt-in, scoped and constrained; no state patch or arbitrary model text',async()=>{
 const profile=['PRIVATE NAME | 21','World', 'PRIVATE BIO','Способности: свет','PRIVATE MEMORY'];
 let calls=0;const ai={run:async(_model,opts)=>{calls++;assert.doesNotMatch(JSON.stringify(opts.messages),/PRIVATE NAME|PRIVATE BIO|PRIVATE MEMORY/);return {response:'{"flags":["energy","origin"]}'}}};
 assert.deepEqual(await advisoryAI(ai,profile),['energy','origin']);assert.equal(calls,1);
 await assert.rejects(advisoryAI({run:async()=>({response:'{"flags":[],"storyStatus":"active"}'})},profile));
 await assert.rejects(advisoryAI({run:async()=>({response:'{"flags":["start story"]}'})},profile));
 await assert.rejects(advisoryAI(null,profile));
});
test('Telegram pregame controls: consent before AI, result persists, stale buttons rejected, no world clock',async()=>{
 const DB=d1(),log=[];let calls=0,seq=0;
 const env={DB,AI:{run:async(_model,opts)=>{calls++;assert.doesNotMatch(JSON.stringify(opts.messages),/PRIVATE BIO/);return {response:'{"flags":["energy"]}'}}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({profile:['Test | 21','World','PRIVATE BIO','Сила: высокая\nИнвентарь: сумка',null,null,null,null]})));
  await msg('/status');assert.match(last().text,/Сила: высокая/);assert.match(last().text,/Скорость: Не указано/);
  await msg('/inventory');assert.match(last().text,/сумка/);assert.match(last().text,/ещё не создан/);
  await msg('/compatibility');assert.equal(calls,0);await click(button('ai_review_offer'));assert.equal(calls,0);
  const approve=button('ai_review_run');await click(approve);assert.equal(calls,1);assert.match(last().text,/РЕКОМЕНДАЦИИ ИИ/);
  assert.deepEqual(state().compatibilityReview.flags,['energy']);await click(approve);assert.equal(calls,1);
  await msg('/compatibility');assert.match(last().text,/Рекомендации ИИ/);
  await msg('/skip');assert.match(last().text,/невозможен/);
  await msg('/continue');assert.equal(state().storyStatus,undefined);assert.equal(state().memory.working.game_time,null);assert.equal(state().memory.significant_turns,0);
  await msg('/new');assert.equal(state().compatibilityReview,null);
 }finally{DB.sql.close()}
});

test('sandbox coordinator: explicit time, event order, decisions, causality, private knowledge and checkpoint requests',async()=>{
 const {diagnosticFixture,simulateTurn,runDiagnostics,gameTime}=await import('./simulation.js');
 const s=diagnosticFixture();
 assert.ok(Object.values(runDiagnostics()).every(Boolean));
 const r=simulateTurn(s,{kind:'move',destination:'b'});
 assert.equal(r.state.simulation.minute,8);assert.equal(r.state.simulation.location,'a');
 assert.equal(r.state.simulation.events[0].done,true);
 assert.equal(r.state.memory.hidden_records[0].game_time,gameTime(3));
 assert.equal(r.state.memory.world_memory[0].game_time,gameTime(5));
 assert.equal(r.state.memory.significant_turns,1);
 assert.equal(r.state.memory.checkpoints.length,0);
 assert.deepEqual(r.checkpointDue,['decision pending']);
 assert.equal(simulateTurn(r.state,{kind:'wait',minutes:20}).changed,false);
 assert.throws(()=>simulateTurn(r.state,{kind:'choose',option:'invalid'}),/clarification/);
 const c=simulateTurn(r.state,{kind:'choose',option:'a'});
 const moved=simulateTurn(c.state,{kind:'move',destination:'b'});
 assert.equal(moved.state.simulation.location,'b');assert.equal(moved.state.simulation.minute,18);
 assert.equal(moved.state.memory.hidden_records.length,1);
 assert.doesNotMatch(JSON.stringify(moved.view),/Тестовое скрытое событие|connections|suspicion/);
 assert.throws(()=>simulateTurn({...s,storyStatus:'waiting'},{kind:'wait',minutes:1}),/not active/);
 assert.throws(()=>simulateTurn(s,{kind:'move',destination:'unknown'}),/known route/);
 assert.throws(()=>simulateTurn(s,{kind:'talk',npc:'n2',words:'hello'}),/Clarify/);
 assert.throws(()=>simulateTurn(s,{kind:'wait',minutes:0}),/duration/);
 const inconsistent=structuredClone(r.state);inconsistent.simulation.minute=9;
 assert.throws(()=>simulateTurn(inconsistent,{kind:'menu'}),/pending event|decision|conflict/);
 assert.equal(s.simulation.minute,0);assert.equal(s.memory.significant_turns,0);
});
test('AI coordinator selects only allowed NPC choices; rejects extra fields and never calls AI for menus',async()=>{
 const {diagnosticFixture,coordinateTurn}=await import('./simulation.js');
 const s=diagnosticFixture();let calls=0;
 const ai={run:async(_m,opts)=>{calls++;assert.doesNotMatch(JSON.stringify(opts.messages),/synthetic secret|Слова игрока/);return {response:'{"choice":"observe"}'}}};
 assert.equal((await coordinateTurn(s,{kind:'menu'},ai)).aiSource,'not-used');assert.equal(calls,0);
 const r=await coordinateTurn(s,{kind:'talk',npc:'n1',words:'test'},ai);
 assert.equal(r.aiSource,'ai');assert.equal(r.state.simulation.npcs[0].relations.suspicion,undefined);assert.equal(calls,1);
 const bad=await coordinateTurn(s,{kind:'talk',npc:'n1',words:'test'},{run:async()=>({response:'{"choice":"observe","storyStatus":"active"}'})});
 assert.equal(bad.aiSource,'fallback');assert.equal(bad.state.simulation.npcs[0].relations.suspicion,1);
 assert.equal(s.memory.significant_turns,0);
});
test('Telegram diagnostics do not create a real story, change profile, memory or saves',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;return {response:'{"choice":"observe"}'}}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,profile:Array(8).fill(null)});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));assert.match(last().text,/✅ Игровое время/);assert.equal(calls,0);assert.deepEqual(state(),original);
  await click(button('diagnostics_ai'));assert.match(last().text,/Workers AI выбрал/);assert.equal(calls,1);
  const after=state();assert.equal(after.storyStatus,undefined);assert.equal(after.simulation,undefined);assert.deepEqual(after.profile,original.profile);assert.deepEqual(after.memory,original.memory);assert.deepEqual(after.saves,original.saves);
 }finally{DB.sql.close()}
});
test('Workers AI structured replies accept object, JSON text and a complete fenced object; reject invalid data',async()=>{
 const {chooseNpcAction}=await import('./simulation.js');
 const plan={options:['observe','withdraw'],preferred:'withdraw'};
 for(const response of [{choice:'observe'},'{"choice":"observe"}','```json\n{"choice":"observe"}\n```']){
  const r=await chooseNpcAction({run:async(model,opts)=>{
   assert.equal(model,'@cf/meta/llama-3.3-70b-instruct-fp8-fast');
   assert.equal(opts.response_format.type,'json_schema');
   assert.deepEqual(opts.response_format.json_schema.properties.choice.enum,plan.options);
   assert.equal(opts.messages[0].role,'system');
   return {response};
  }},plan);
  assert.deepEqual(r,{choice:'observe',source:'ai'});
 }
 for(const [response,reason] of [[null,'empty'],[' ','empty'],['invalid','format'],['preface {"choice":"observe"}','format'],[{choice:'invent'},'schema'],[{choice:'observe',hidden:'x'},'schema'],[[], 'schema']]){
  const r=await chooseNpcAction({run:async()=>({response})},plan);
  assert.deepEqual(r,{choice:'withdraw',source:'fallback',reason});
 }
 for(const [ai,reason] of [[null,'binding'],[{run:async()=>{throw Object.assign(Error('private error'),{status:429})}},'quota'],[{run:async()=>{throw Error('JSON schema could not be met')}},'format'],[{run:async()=>{throw Error('private provider error')}},'service']]){
  assert.deepEqual(await chooseNpcAction(ai,plan),{choice:'withdraw',source:'fallback',reason});
 }
 assert.deepEqual(await advisoryAI({run:async()=>({response:{flags:['energy']}})},['Test | 21','World']),['energy']);
});
test('Narrative diagnostics: constrained dialogue, public events, decision boundary and no secret in prompt or scene',async()=>{
 const {narrativeDiagnostics}=await import('./narrative.js');
 let calls=0;
 const r=await narrativeDiagnostics({run:async(_model,opts)=>{
  calls++;assert.doesNotMatch(JSON.stringify(opts),/PRIVATE_SYNTHETIC_SECRET|Слова игрока|telegram_id/);
  assert.ok(opts.response_format.json_schema.properties.candidate.enum.includes('withdraw:1'));
  return {response:{candidate:'withdraw:1'}};
 }});
 assert.equal(calls,1);assert.equal(r.source,'ai');assert.ok(Object.values(r.checks).every(Boolean));
 assert.match(r.scenes[0],/Я не хочу продолжать разговор/);
 assert.doesNotMatch(r.scenes.join(' '),/PRIVATE_SYNTHETIC_SECRET/);
 const bad=await narrativeDiagnostics({run:async()=>({response:{candidate:'withdraw:1',text:'invented'}})});
 assert.equal(bad.source,'fallback');assert.equal(bad.reason,'schema');assert.ok(Object.values(bad.checks).every(Boolean));
 const missing=await narrativeDiagnostics(null);assert.equal(missing.reason,'binding');assert.ok(Object.values(missing.checks).every(Boolean));
});
test('Telegram narrative sample writes only test delivery metadata, does not create player story',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;return {response:{candidate:'withdraw:1'}}}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,profile:Array(8).fill(null)});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));const b=button('diagnostics_narrative');
  await click(b);assert.match(last().text,/✅ ИИ выбрал допустимую реакцию/);assert.match(last().text,/История не запущена/);assert.equal(calls,1);
  const {lastNarrativeAIAt,recentUpdateIds,...after}=state();
  const {recentUpdateIds:oldIds,...prior}=original;
  assert.ok(lastNarrativeAIAt);assert.deepEqual(after,prior);
  await click(b);assert.equal(calls,1);
 }finally{DB.sql.close()}
});
test('Free actions: exact speech, observation, time, accessible routes, ambiguous input and pending choices',async()=>{
 const {dynamicDiagnostics,parseFreeAction}=await import('./dynamic.js');
 const {diagnosticFixture}=await import('./simulation.js');
 const s=diagnosticFixture();s.simulation.locations[1].aliases=['архив'];
 assert.deepEqual(parseFreeAction(s,'Иду в архив'),{kind:'move',destination:'b'});
 assert.deepEqual(parseFreeAction(s,'Жду 2 часа'),{kind:'wait',minutes:120});
 for(const text of ['Жду 0 минут','Жду 100 часов','Иду в архив и жду 5 минут','/start','[ООС: привет]','Не иду в архив','Жду 3 минуты\nИду в архив']){
  assert.equal(parseFreeAction(s,text).kind,'clarify');
 }
 let calls=0;
 const r=await dynamicDiagnostics({run:async(_m,opts)=>{
  calls++;const input=JSON.parse(opts.messages[1].content);
  assert.doesNotMatch(JSON.stringify(input),/PRIVATE_SYNTHETIC_SECRET|telegram_id|Слова игрока/);
  return calls===1?{response:'Мира выслушивает обращение посетителя.'}:{response:{approved:true}};
 }});
 assert.equal(calls,2);assert.equal(r.preview.source,'ai');assert.ok(Object.values(r.checks).every(Boolean));
 assert.doesNotMatch(r.scenes.join(' '),/PRIVATE_SYNTHETIC_SECRET/);
 assert.match(r.scenes[0],/Мира: слушает обращение/);assert.match(r.scenes[0],/Слушаю тебя/);
});
test('Dynamic model drafts fail closed on invalid references or reviewer rejection; no model state patch',async()=>{
 const {dynamicDiagnostics}=await import('./dynamic.js');
 let calls=0;
 const bad=await dynamicDiagnostics({run:async()=>{calls++;return {response:{scene:'Новый выдуманный факт.',refs:['wrong']}}}});
 assert.equal(calls,2);assert.equal(bad.preview.reason,'format');assert.ok(Object.values(bad.checks).every(Boolean));
 calls=0;
 const rejected=await dynamicDiagnostics({run:async(_m,opts)=>{
  calls++;const input=JSON.parse(opts.messages[1].content);
  return input.evidence?{response:'Игрок сам выбрал действие.'}:{response:{approved:false}};
 }});
 assert.equal(calls,4);assert.equal(rejected.preview.reason,'review');assert.equal(rejected.preview.draft,undefined);
 const missing=await dynamicDiagnostics(null);assert.equal(missing.preview.reason,'binding');
});
test('Telegram dynamic test is isolated from profile, memory and saves',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async(_m,opts)=>{calls++;const input=JSON.parse(opts.messages[1].content);assert.doesNotMatch(JSON.stringify(input),/PRIVATE PLAYER/);return calls===1?{response:'Мира выслушивает обращение посетителя.'}:{response:{approved:true}}}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_dynamic'));
  assert.match(last().text,/Модельная проверка|модельная проверка/);assert.match(last().text,/История не запущена/);assert.equal(calls,2);
  const {lastDynamicAIAt,recentUpdateIds,...after}=state(),{recentUpdateIds:oldIds,...prior}=original;
  assert.ok(lastDynamicAIAt);assert.deepEqual(after,prior);
 }finally{DB.sql.close()}
});
test('Living world daily schedule advances only on simulated time and preserves private NPC facts',async()=>{
 const {livingDiagnostics,livingFixture}=await import('./living-world.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(livingDiagnostics().checks).every(Boolean));
 const s=livingFixture();
 const atOne=simulateTurn(s,{kind:'wait',minutes:1});
 const interruptedTalk=simulateTurn(atOne.state,{kind:'talk',npc:'n1',words:'test'});
 assert.match(recordsFor(interruptedTalk.state).find(r=>r.id.endsWith('-unavailable')).text,/не состоялось/);
 assert.throws(()=>simulateTurn(interruptedTalk.state,{kind:'talk',npc:'n1',words:'test'}),/Clarify/);
 function recordsFor(state){return [...state.memory.recent,...state.memory.archive.flatMap(a=>a.records)]}
 const invalid=livingFixture();invalid.simulation.routines[1].at=3;
 assert.throws(()=>simulateTurn(invalid,{kind:'wait',minutes:1}),/routine/);
 const invalidArrival=livingFixture();invalidArrival.simulation.routines[1].requires='leave';
 assert.throws(()=>simulateTurn(invalidArrival,{kind:'wait',minutes:1}),/routine/);
});
test('Living world skips unmet NPC schedule dependencies without inventing meetings',async()=>{
 const {livingFixture}=await import('./living-world.js');
 const {simulateTurn}=await import('./simulation.js');
 const s=livingFixture();s.simulation.npcs[0].location='b';
 const stopped=simulateTurn(s,{kind:'wait',minutes:40});
 const selected=simulateTurn(stopped.state,{kind:'choose',option:'wait'});
 const done=simulateTurn(selected.state,{kind:'wait',minutes:6});
 assert.equal(done.state.simulation.events.find(e=>e.id==='routine-0-work').routineOutcome,'skipped');
 assert.equal(done.state.simulation.events.find(e=>e.id==='routine-0-meet').routineOutcome,'skipped');
 assert.equal(done.state.simulation.npcs[0].goalProgress,undefined);
 assert.equal(done.state.simulation.npcs[0].connections,undefined);
});
test('Telegram living diagnostics never persists synthetic simulation or touches player data',async()=>{
 const DB=d1(),log=[];let seq=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,profile:Array(8).fill(null)});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_living'));
  assert.match(last().text,/✅ Повторение распорядка/);assert.doesNotMatch(last().text,/❌|работает над заказом|Мира и Лев встретились/);
  assert.match(last().text,/История не запущена/);assert.deepEqual(state(),original);
 }finally{DB.sql.close()}
});
test('NPC psychology: goal competition, experience, clock splitting and private knowledge',async()=>{
 const {psychologyFixture,psychologyDiagnostics}=await import('./psychology-diagnostics.js');
 const {simulateTurn,coordinateTurn}=await import('./simulation.js');
 const {refreshGoal}=await import('./psychology.js');
 assert.ok(Object.values(psychologyDiagnostics().checks).every(Boolean));
 const invalid=psychologyFixture();invalid.simulation.npcs[0].psychology.fatigue=1001;
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/psychology/);
 const stale=psychologyFixture();stale.simulation.npcs[0].psychology.activeGoal='craft';
 assert.throws(()=>simulateTurn(stale,{kind:'menu'}),/psychology/);
 const bad=psychologyFixture();bad.simulation.routines.find(r=>r.id==='work').alternatives[0].goal='unknown';
 assert.throws(()=>simulateTurn(bad,{kind:'menu'}),/routine/);
 // At minute one fatigue crosses the threshold; AI must see actual turn-time candidates,
 // not the previous state. Invalid model choices fall back to the preferred action.
 const s=psychologyFixture();const n=s.simulation.npcs[0];n.psychology.fatigue=699;refreshGoal(n);
 let seen;const result=await coordinateTurn(s,{kind:'talk',npc:'n1',words:'test'},{run:async(_model,opts)=>{
  seen=JSON.parse(opts.messages[1].content);return {response:{choice:'respond'}};
 }});
 assert.deepEqual(seen.options,['observe','withdraw','pursue_goal']);assert.equal(seen.preferred,'pursue_goal');
 assert.equal(result.aiSource,'fallback');assert.equal(result.reactionPlan.preferred,'pursue_goal');
 assert.equal(result.state.simulation.npcs[0].psychology.fatigue,700);
 assert.equal(s.simulation.npcs[0].psychology.fatigue,699);
});
test('Telegram psychology diagnostic only uses synthetic NPCs and does not persist player state',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_psychology'));
  assert.match(last().text,/✅ Выбор занятия и смена приоритета целей/);
  assert.equal((last().text.match(/✅/g)||[]).length,9);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|activeGoal|fatigue/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);assert.deepEqual(state(),original);
 }finally{DB.sql.close()}
});
test('NPC social evolution: directional friendship, independent romance, rejection, betrayal and reconciliation',async()=>{
 const {socialFixture,socialDiagnostics}=await import('./social-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(socialDiagnostics().checks).every(Boolean));
 const invalid=socialFixture();invalid.simulation.npcs[0].social.age=17;
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/social/);
 const inconsistent=socialFixture();inconsistent.simulation.npcs[0].social.ties.n2.partnered=true;
 assert.throws(()=>simulateTurn(inconsistent,{kind:'menu'}),/social/);
 const bad=socialFixture();bad.simulation.routines.find(r=>r.id==='mutual').delta=10;
 assert.throws(()=>simulateTurn(bad,{kind:'menu'}),/routine/);
 const apart=socialFixture();apart.simulation.npcs[2].location='a';
 const r=simulateTurn(apart,{kind:'wait',minutes:8});
 assert.equal(r.state.simulation.events.find(e=>e.id==='routine-0-one-sided').routineOutcome,'skipped');
 assert.equal(r.state.simulation.npcs[0].social.ties.n3,undefined);
 // When observers are actually present, only observable statements are shown.
 const visible=socialFixture();visible.simulation.location='b';
 const v=simulateTurn(visible,{kind:'wait',minutes:8});
 assert.match(JSON.stringify(v.view),/отказывается/);
 assert.doesNotMatch(JSON.stringify(v.view),/attraction|grievance|preferences|partnered/);
});
test('Telegram social diagnostics expose checks but never save synthetic relationships or call AI',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_social'));
  assert.equal((last().text.match(/✅/g)||[]).length,13);
  assert.match(last().text,/✅ Безответная симпатия и соблюдение отказа/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|attraction|grievance/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);assert.deepEqual(state(),original);
 }finally{DB.sql.close()}
});
test('Abstract combat: explicit actions, independent NPC response, world limits, outcomes and recovery',async()=>{
 const {combatFixture,combatDiagnostics}=await import('./combat-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(combatDiagnostics().checks).every(Boolean));
 const clean=()=>{const s=combatFixture();s.simulation.events=[];return s};
 const s=clean(),before=JSON.stringify(s);
 assert.throws(()=>simulateTurn(s,{kind:'wait',minutes:60}),/Combat requires/);
 assert.throws(()=>simulateTurn(s,{kind:'recover',mode:'care',minutes:5}),/Combat requires/);
 assert.throws(()=>simulateTurn(s,{kind:'combat',action:'unknown'}),/Invalid combat action/);
 assert.equal(JSON.stringify(s),before);
 const invalid=clean();invalid.simulation.combat.player.stamina=-1;
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/combat/);
 const incompatible=clean();incompatible.simulation.combat.player.ability.system='other';
 assert.throws(()=>simulateTurn(incompatible,{kind:'combat',action:'energy'}),/Invalid combat action/);
 const weak=clean();weak.simulation.combat.player.condition=1;
 const loss=simulateTurn(weak,{kind:'combat',action:'strike'});
 assert.equal(loss.state.simulation.combat.status,'defeat');
 assert.throws(()=>simulateTurn(loss.state,{kind:'recover',mode:'care',minutes:5}),/incapacitated/);
 assert.throws(()=>simulateTurn(loss.state,{kind:'move',destination:'b'}),/incapacitated/);
 const away=clean();away.simulation.routines=[{id:'depart',kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrival',at:1},{id:'arrival',kind:'arrive',npc:'n1',departure:'depart',at:11}];
 const interrupted=simulateTurn(away,{kind:'combat',action:'strike'});
 assert.equal(interrupted.state.simulation.combat.status,'interrupted');assert.equal(interrupted.state.simulation.combat.round,0);assert.equal(interrupted.state.simulation.combat.player.stamina,100);
 const care=clean();care.simulation.combat.player.condition=50;care.simulation.combat.status='surrendered';
 care.simulation.events=[{id:'decision',due:2,text:'Решение',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];
 const stop=simulateTurn(care,{kind:'recover',mode:'care',minutes:5});
 assert.equal(stop.state.simulation.minute,2);assert.equal(stop.state.simulation.combat.kits,1);assert.equal(stop.state.simulation.combat.player.condition,50);
 const partial=simulateTurn(care,{kind:'recover',mode:'rest',minutes:5});assert.equal(partial.state.simulation.combat.player.condition,52);
 const unsafe=clean();unsafe.simulation.combat.status='surrendered';unsafe.simulation.combat.rules.safeLocations=['b'];
 assert.throws(()=>simulateTurn(unsafe,{kind:'recover',mode:'rest',minutes:10}),/Invalid recovery/);
});
test('Telegram combat diagnostic never uses live player state, AI or persistence',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 const state=()=>JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state);
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_combat'));
  assert.equal((last().text.match(/✅/g)||[]).length,12);
  assert.match(last().text,/✅ Победа, поражение и ничья/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|durability/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);assert.deepEqual(state(),original);
 }finally{DB.sql.close()}
});

test('Development: authored practice, learning, awakening, bounded forms, interruptions and memory',async()=>{
 const {developmentFixture,developmentDiagnostics}=await import('./progression-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 const {parseFreeAction}=await import('./dynamic.js');
 assert.ok(Object.values(developmentDiagnostics().checks).every(Boolean));
 const s=developmentFixture(),before=JSON.stringify(s);
 assert.throws(()=>simulateTurn(s,{kind:'develop',mode:'awaken',id:'missing'}),/Invalid development/);
 assert.throws(()=>simulateTurn(s,{kind:'develop',mode:'equip',id:'spark'}),/Invalid development/);
 const wrong=developmentFixture();wrong.simulation.combat.rules.maxEnergyPower=20;
 const trained=simulateTurn(wrong,{kind:'develop',mode:'practice',id:'strength'});
 assert.throws(()=>simulateTurn(trained.state,{kind:'develop',mode:'study',id:'spark'}),/Invalid development/);
 const malformed=developmentFixture();malformed.simulation.combat.player.power=100;
 assert.throws(()=>simulateTurn(malformed,{kind:'menu'}),/Invalid development/);
 const active=developmentFixture();active.simulation.combat.status='active';
 assert.throws(()=>simulateTurn(active,{kind:'develop',mode:'practice',id:'strength'}),/Combat requires/);
 const exhausted=developmentFixture();exhausted.simulation.combat.player.stamina=0;
 assert.equal(parseFreeAction(exhausted,'Тренирую силу').kind,'clarify');
 assert.equal(JSON.stringify(s),before);
});
test('Telegram development diagnostic leaves actual player data untouched',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_development'));
  assert.equal((last().text.match(/✅/g)||[]).length,13);
  assert.match(last().text,/✅ Пробуждение скрытой способности/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_SYNTHETIC_GIFT/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Independent NPC research and bounded procedural creation: failures, time, privacy and explicit player choice',async()=>{
 const {researchFixture,researchDiagnostics}=await import('./research-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 const {composeTechnique}=await import('./research.js');
 assert.ok(Object.values(researchDiagnostics().checks).every(Boolean));
 const s=researchFixture();const before=JSON.stringify(s);
 const invalid=researchFixture();invalid.simulation.npcs[0].research.known.push('foreign');
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/Invalid technique research/);
 const fake=researchFixture();fake.simulation.npcs[0].research.created=[{id:'fake',name:'fake',system:'aether',power:60,cost:1}];
 assert.throws(()=>simulateTurn(fake,{kind:'menu'}),/Invalid technique research/);
 const badRule=researchFixture();badRule.simulation.research.system='other';
 assert.throws(()=>simulateTurn(badRule,{kind:'menu'}),/Invalid technique research/);
 const interrupted=researchFixture();interrupted.simulation.routines[0].finish='nope';
 assert.throws(()=>simulateTurn(interrupted,{kind:'menu'}),/Invalid living-world routine/);
 const a={id:'x',name:'X',system:'aether',power:50,cost:10},b={id:'y',name:'Y',system:'aether',power:40,cost:20};
 assert.deepEqual(composeTechnique(a,b,'aether',60),composeTechnique(b,a,'aether',60));
 assert.equal(composeTechnique(a,b,'aether',60).power,60);
 assert.equal(JSON.stringify(s),before);
});
test('Telegram research diagnostic uses synthetic NPCs and never writes player state or calls AI',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_research'));
  assert.equal((last().text.match(/✅/g)||[]).length,13);
  assert.match(last().text,/✅ Процедурное создание техники/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_INHERITED/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Finite fictional economy: inventory, conserved money, ownership, price changes, crafting, wear and NPC work',async()=>{
 const {economyFixture,economyDiagnostics}=await import('./economy-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(economyDiagnostics().checks).every(Boolean));
 const s=economyFixture(),before=JSON.stringify(s);
 const invalid=economyFixture();invalid.simulation.economy.accounts[0].items.push({id:'tool',qty:1,condition:3});
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/Invalid economy/);
 const negative=economyFixture();negative.simulation.economy.accounts[0].cash=-1;
 assert.throws(()=>simulateTurn(negative,{kind:'menu'}),/Invalid economy/);
 const badStock=economyFixture();badStock.simulation.economy.nodes[0].remaining=-1;
 assert.throws(()=>simulateTurn(badStock,{kind:'menu'}),/Invalid economy/);
 assert.throws(()=>simulateTurn(s,{kind:'economy',mode:'buy',id:'market',item:'wood',qty:-1}),/Invalid economy/);
 assert.throws(()=>simulateTurn(s,{kind:'economy',mode:'craft',id:'repair'}),/Invalid economy/);
 assert.throws(()=>simulateTurn(s,{kind:'economy',mode:'gather',id:'private'}),/Invalid economy/);
 assert.equal(JSON.stringify(s),before);
});
test('Telegram economy diagnostic never reads actual inventory, changes player state or calls AI',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_economy'));
  assert.equal((last().text.match(/✅/g)||[]).length,15);
  assert.match(last().text,/✅ Обмен товарами и сохранение денег/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_TRADER|PRIVATE_WORKSHOP/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Fictional politics: independent diplomacy, conservation, borders, reputation, local news and private factions',async()=>{
 const {politicsFixture,politicsDiagnostics}=await import('./politics-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(politicsDiagnostics().checks).every(Boolean));
 const s=politicsFixture(),before=JSON.stringify(s);
 const invalid=politicsFixture();invalid.simulation.politics.relations[0].embargoA=true;invalid.simulation.politics.relations[0].pact='alliance';
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/Invalid political/);
 const secret=politicsFixture();secret.simulation.politics.territories[0].controller='f3';
 assert.throws(()=>simulateTurn(secret,{kind:'menu'}),/Invalid political/);
 const fake=politicsFixture();fake.simulation.politics.bulletins.push({id:'made-up',location:'a',text:'fake',source:'fake'});
 assert.throws(()=>simulateTurn(fake,{kind:'menu'}),/Invalid political/);
 assert.throws(()=>simulateTurn(s,{kind:'civic',mode:'join',id:'f3'}),/Invalid political/);
 assert.throws(()=>simulateTurn(s,{kind:'civic',mode:'join',id:'f1'}),/Invalid political/);
 const travelled=simulateTurn(s,{kind:'move',destination:'b'}),again=simulateTurn(travelled.state,{kind:'observe'});
 assert.equal(again.state.memory.world_memory.filter(r=>r.id.startsWith('bulletin-')).length,1);
 assert.equal(JSON.stringify(s),before);
});
test('Telegram politics diagnostic is synthetic and never saves faction state to actual player',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_politics'));
  assert.equal((last().text.match(/✅/g)||[]).length,13);
  assert.match(last().text,/✅ Эмбарго и ограничение торговли/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_FACTION/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Fictional geography: weather, calendar, transport, bounded ecology, discovery and interruptions',async()=>{
 const {geographyFixture,geographyDiagnostics}=await import('./geography-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(geographyDiagnostics().checks).every(Boolean));
 const s=geographyFixture(),before=JSON.stringify(s);
 const invalid=geographyFixture();invalid.simulation.geography.renewables[0].capacity=1;
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/Invalid geography/);
 const fake=geographyFixture();fake.simulation.events.push({id:'nature-1-a',due:1440,text:'Nature cycle',kind:'world',visibility:'player',done:false,witnesses:[],nature:'a'});
 assert.throws(()=>simulateTurn(fake,{kind:'menu'}),/Invalid geography/);
 assert.throws(()=>simulateTurn(s,{kind:'move',destination:'c'}),/No known route/);
 const pending=geographyFixture();pending.simulation.minute=1439;
 pending.simulation.events.push({id:'decision',due:1440,text:'Решение',kind:'decision',visibility:'player',done:false,witnesses:[],options:[{id:'yes',text:'Да'},{id:'no',text:'Нет'}]});
 const stopped=simulateTurn(pending,{kind:'wait',minutes:10});
 assert.equal(stopped.state.simulation.geography.species[0].population,9);
 assert.equal(stopped.state.simulation.events.filter(e=>e.nature&&e.done).length,0);
 const chosen=simulateTurn(stopped.state,{kind:'choose',option:'yes'});
 assert.equal(chosen.state.simulation.geography.species[0].population,7);
 assert.equal(chosen.state.simulation.events.filter(e=>e.nature&&e.done).length,3);
 assert.equal(JSON.stringify(s),before);
});
test('Telegram geography diagnostic is synthetic and never saves environmental state to actual player',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_geography'));
  assert.equal((last().text.match(/✅/g)||[]).length,13);
  assert.match(last().text,/✅ Климат, сезоны и игровой календарь/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_VALLEY|PRIVATE_REGION|PRIVATE_SPECIES/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Authored dynamic storylines: voluntary jobs, missed opportunities, deterministic branches and delayed consequences',async()=>{
 const {storylineFixture,storylineDiagnostics}=await import('./storyline-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(storylineDiagnostics().checks).every(Boolean));
 const s=storylineFixture(),before=JSON.stringify(s);
 const invalid=storylineFixture();invalid.simulation.storylines.lines[0].gates=[{kind:'previous',line:'success',value:'completed'}];
 assert.throws(()=>simulateTurn(invalid,{kind:'menu'}),/Invalid storyline/);
 const fake=storylineFixture();fake.simulation.storylines.progress[0].phase='completed';
 assert.throws(()=>simulateTurn(fake,{kind:'menu'}),/Invalid storyline/);
 const forged=storylineFixture();forged.simulation.events.push({id:'story-supply-effect',due:20,text:'Story opportunity',kind:'world',visibility:'hidden',done:true,witnesses:[],storyline:{id:'supply',stage:'effect'}});
 assert.throws(()=>simulateTurn(forged,{kind:'menu'}),/Invalid storyline/);
 const opened=simulateTurn(s,{kind:'wait',minutes:2});
 assert.throws(()=>simulateTurn(opened.state,{kind:'storyline',mode:'accept',id:'private'}),/Invalid storyline/);
 assert.throws(()=>simulateTurn(opened.state,{kind:'storyline',mode:'accept',id:'remote'}),/Invalid storyline/);
 const accepted=simulateTurn(opened.state,{kind:'storyline',mode:'accept',id:'supply'});
 assert.throws(()=>simulateTurn(accepted.state,{kind:'storyline',mode:'accept',id:'supply'}),/Invalid storyline/);
 const atDeadline=simulateTurn(accepted.state,{kind:'wait',minutes:4});
 const late=simulateTurn(atDeadline.state,{kind:'economy',mode:'work',id:'work'});
 assert.equal(late.state.simulation.minute,12);
 assert.equal(late.state.simulation.storylines.progress[0].phase,'npc');
 assert.equal(JSON.stringify(s),before);
});
test('Telegram storyline diagnostic never saves synthetic plots, calls AI or changes actual player data',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_storylines'));
  assert.equal((last().text.match(/✅/g)||[]).length,14);
  assert.match(last().text,/✅ Отложенные последствия/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER|PRIVATE_STORY/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(JSON.parse(DB.sql.prepare('SELECT state FROM mlw_players_v1 WHERE telegram_id=?').get('42').state),original);
 }finally{DB.sql.close()}
});

test('Original world generator: reproducible laws, explicit compatibility and integrated disposable state',async()=>{
 const {generateWorld,worldFromId,compileWorld,reviewWorldCompatibility}=await import('./worlds.js');
 const {worldDiagnostics}=await import('./world-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 assert.ok(Object.values(worldDiagnostics().checks).every(Boolean));
 for(const seed of [0,42,4294967295])for(const genre of ['fantasy','science','modern'])for(const era of ['early','late'])for(const timeline of ['canonical','alternate']){
  const definition=generateWorld({seed,genre,era,timeline});
  assert.deepEqual(worldFromId(definition.id),definition);
  const state={storyStatus:'active',story_id:'synthetic-world-test',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(definition)};
  const before=JSON.stringify(state);
  assert.deepEqual(simulateTurn(state,{kind:'menu'}).state,state);
  assert.ok(simulateTurn(state,{kind:'wait',minutes:50}).state.simulation.minute===50);
  assert.equal(JSON.stringify(state),before);
  assert.equal(preflight(['Test | 27 | Раса: human',definition.id]).generatedReview.status,'compatible');
 }
 const d=generateWorld({seed:42,genre:'modern',era:'early',timeline:'canonical'});
 assert.equal(preflight(['Test | 27 | Раса: human',d.id,null,'Энергия: aether']).status,'blocked');
 assert.equal(preflight(['Test | 27',d.id]).generatedReview.status,'needs_confirmation');
 assert.equal(preflight(['Test | 27','External setting']).status,'unverified');
 assert.equal(worldFromId('original-modern-000-early-canonical'),null);
 assert.equal(reviewWorldCompatibility(null,{}).status,'unverified');
 assert.throws(()=>compileWorld({...d,laws:{...d.laws,crossWorld:true}}),/Invalid world/);
});
test('Telegram world diagnostic and previews are read-only, independent of actual player',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  const row=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 WHERE telegram_id=?').get('42');
  const before=row();
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_worlds'));
  assert.equal((last().text.match(/✅/g)||[]).length,15);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER/);
  assert.match(last().text,/История не запущена/);
  assert.deepEqual(row(),before);
  await click(button('menu'));const menuBefore=row();
  await click(button('catalog'));await click(button('wp:fantasy:42:early:canonical'));
  assert.match(last().text,/original-fantasy-16-early-canonical/);
  assert.match(last().text,/История не запущена/);
  await click(button('wp:fantasy:43:early:canonical'));
  await click(button('wp:fantasy:43:late:canonical'));
  await click(button('wp:fantasy:43:late:alternate'));
  assert.match(last().text,/original-fantasy-17-late-alternate/);
  assert.ok(last().reply_markup.inline_keyboard.flat().every(b=>Buffer.byteLength(b.callback_data)<=64));
  assert.deepEqual(row(),menuBefore);assert.equal(calls,0);
 }finally{DB.sql.close()}
});

test('Integrated synthetic world: long turns, cross-system causality, replay and snapshot checks',async()=>{
 const {integrationDiagnostics}=await import('./integration-diagnostics.js');
 const r=await integrationDiagnostics();
 assert.equal(Object.keys(r.checks).length,17);
 assert.deepEqual(Object.entries(r.checks).filter(([,v])=>!v),[]);
 assert.equal(r.turns,25);assert.equal(r.days,9);
});
test('Interrupted observation does not record local news as newly discovered',async()=>{
 const {politicsFixture}=await import('./politics-diagnostics.js');
 const {simulateTurn}=await import('./simulation.js');
 const s=politicsFixture();s.simulation.politics.agenda.find(a=>a.id==='news').location='a';
 const decision=(id,due)=>({id,due,text:'Решение',kind:'decision',visibility:'player',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]});
 s.simulation.events.push(decision('stop-travel',4),decision('stop-observe',5));
 const travel=simulateTurn(s,{kind:'move',destination:'b'});
 assert.equal(travel.state.simulation.location,'a');
 assert.equal(travel.state.simulation.politics.bulletins.length,1);
 const chosen=simulateTurn(travel.state,{kind:'choose',option:'a'});
 const observed=simulateTurn(chosen.state,{kind:'observe'});
 assert.equal(observed.state.simulation.pending,'stop-observe');
 assert.ok(!records(observed.state.memory).some(r=>r.id.startsWith('bulletin-')));
 const resumed=simulateTurn(observed.state,{kind:'choose',option:'a'});
 const seen=simulateTurn(resumed.state,{kind:'observe'});
 assert.equal(records(seen.state.memory).filter(r=>r.id.startsWith('bulletin-')).length,1);
});
test('Telegram integrated diagnosis never writes player state, calls AI, or leaks real data',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  const row=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 WHERE telegram_id=?').get('42'),before=row();
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_integration'));
  assert.equal((last().text.match(/✅/g)||[]).length,17);
  assert.match(last().text,/25 последовательных ходов; 9 игровых суток/);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER/);
  assert.match(last().text,/История не запущена/);assert.equal(calls,0);
  assert.deepEqual(row(),before);
 }finally{DB.sql.close()}
});

test('Server save adapter uses atomic SQL, integrity checks and isolated disposable D1-compatible rows',async()=>{
 const {serverSaveDiagnostics}=await import('./server-save-diagnostics.js');
 const DB=d1();try{
  const result=await serverSaveDiagnostics(DB);
  assert.equal(Object.keys(result.checks).length,17);
  assert.deepEqual(Object.entries(result.checks).filter(([,v])=>!v),[]);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostics_v1').get().n,0);
 }finally{DB.sql.close()}
});
test('Server save survives pre-commit failure and lost acknowledgement without applying a turn twice',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {generateWorld,compileWorld}=await import('./worlds.js');
 const DB=d1(),id='test-'+crypto.randomUUID(),base=serverSave(DB);
 const state={storyStatus:'active',story_id:'synthetic-server-save',consentAt:'synthetic',confirmed:true,memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'modern',era:'late',timeline:'canonical'}))};
 const failDB=after=>({prepare:DB.prepare.bind(DB),async batch(stmts){if(after)await DB.batch(stmts);throw Error('synthetic outage')}});
 try{
  await base.init();await base.create(id,state);
  await assert.rejects(()=>serverSave(failDB(false)).commit(id,0,10,{kind:'wait',minutes:1}),/synthetic outage/);
  assert.equal((await base.read(id)).revision,0);
  await assert.rejects(()=>serverSave(failDB(true)).commit(id,0,10,{kind:'wait',minutes:1}),/synthetic outage/);
  const recovered=await serverSave(DB).read(id);assert.equal(recovered.revision,1);assert.equal(recovered.state.simulation.minute,1);
  const retry=await base.commit(id,0,10,{kind:'wait',minutes:1});assert.equal(retry.status,'duplicate');assert.equal(retry.response,recovered.response);
  assert.deepEqual(await base.read(id),recovered);
  assert.equal(await base.remove(id),true);
 }finally{DB.sql.close()}
});
test('Telegram server save diagnostic uses separate tables and cleans up without changing player row',async()=>{
 const DB=d1(),log=[];let seq=0,calls=0;
 const env={MLW_ADMIN_CHAT_ID:"42",DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const msg=text=>onGameUpdate(env,{update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}},tg);
 const click=data=>onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}},tg);
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  const before=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_saves'));
  assert.equal((last().text.match(/✅/g)||[]).length,17);
  assert.doesNotMatch(last().text,/❌|PRIVATE PLAYER/);assert.match(last().text,/История не запущена/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),before);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostics_v1').get().n,0);assert.equal(calls,0);
 }finally{DB.sql.close()}
});

test('Interactive Telegram sandbox: explicit start, factual scenes, durable turns, recovery, deletion and real-player isolation',async()=>{
 const DB=d1(),log=[];let seq=100,calls=0,failSend=false;
 const env={DB,AI:{run:async()=>{calls++;throw Error('must not call AI')}}};
 const tg=async(_e,method,body)=>{if(failSend&&method==='sendMessage')throw Error('lost Telegram delivery');log.push({method,body})};
 const update=(text,id=42,request=++seq)=>({update_id:request,message:{from:{id},chat:{id,type:'private'},text}});
 const run=u=>onGameUpdate(env,u,tg);
 const msg=(text,id)=>run(update(text,id));
 const click=(data,id=42,request=++seq)=>run({update_id:request,callback_query:{id:'q'+request,from:{id},message:{chat:{id,type:'private'}},data}});
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const button=prefix=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix)).callback_data;
 const stored=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').all();
 const state=()=>JSON.parse(stored()[0].current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
 try{
  await msg('/sandbox');assert.match(last().text,/согласие/i);
  assert.equal(real().length,0);
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['PRIVATE PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('43',JSON.stringify({...original,session:'another-test'}));
  const before=real();
  await msg('/test осматриваюсь');assert.match(last().text,/Нет активного/);assert.equal(stored().length,0);
  await msg('/sandbox');assert.equal(stored().length,0);const create=button('sandbox_start:');
  await click(create);const createdRequest=seq;
  assert.equal(state().state.simulation.turn,0);assert.match(last().text,/Учебный мир создан/);
  assert.doesNotMatch(stored()[0].current,/PRIVATE PLAYER|another-test/);
  const observe=update('/test осматриваюсь');
  await run(observe);assert.match(last().text,/Тестовый ход сохранён/);
  const first=state();assert.equal(first.state.simulation.turn,1);assert.match(first.response,/День 1 00:01/);
  assert.equal(first.state.memory.significant_turns,1);
  await run(observe);assert.deepEqual(state(),first);assert.ok(last().text.includes(first.response));
  await msg('/test принимаю задание Помощь мастерской');assert.match(last().text,/Тестовый ход сохранён/);
  const work=update('/test работаю У мастера');
  failSend=true;await assert.rejects(()=>run(work),/lost Telegram delivery/);failSend=false;
  const done=state();assert.equal(done.state.simulation.turn,3);assert.equal(done.state.simulation.economy.accounts.find(a=>a.owner==='player').cash,8);
  await run(work);assert.deepEqual(state(),done);assert.ok(last().text.includes(done.response));
  await msg('/sandbox');assert.match(last().text,/Ход: 3/);assert.match(last().text,/Средства: 8/);
  const restore=button('sandbox_restore_offer:');
  await msg('/menu');await msg('/continue');assert.deepEqual(state(),done);assert.match(last().text,/не запущен|недоступ/i);
  await msg('/test неизвестное действие');assert.deepEqual(state(),done);
  await msg('/sandbox',43);assert.match(last().text,/Подтверждения|подтверждения/);assert.equal(stored().length,1);
  await click(restore,43);assert.match(last().text,/устарело/);
  assert.deepEqual(real(),before);
  // Corrupt only the artificial snapshot; previous stays valid.
  DB.sql.prepare("UPDATE mlw_sandbox_v1 SET current='CORRUPTED'").run();
  await msg('/sandbox');assert.match(last().text,/повреждён/);
  await click(button('sandbox_restore_offer:'));assert.match(last().text,/Последний ход будет потерян/);
  await click(button('sandbox_restore:'));assert.match(last().text,/снимок восстановлен/);
  assert.equal(state().state.simulation.turn,2);assert.equal(state().revision,4);
  await run(work);assert.equal(state().state.simulation.turn,2);
  await msg('/test работаю У мастера');assert.equal(state().state.simulation.turn,3);
  await msg('/sandbox');await click(button('sandbox_erase_offer:'));await click(button('sandbox_erase:'));
  assert.equal(stored()[0].current,'');assert.equal(stored()[0].previous,null);
  await click(create,42,createdRequest);assert.equal(stored()[0].current,''); // old button/retry cannot resurrect erased state
  await msg('/sandbox');await click(button('sandbox_start:'));assert.equal(state().state.simulation.turn,0);
  assert.deepEqual(real(),before);
  await msg('/delete_data');await click(button('delete_confirm'));await click(button('delete_execute'));
  assert.equal(stored().length,0);assert.deepEqual(real(),[before[1]]);assert.equal(calls,0);
 }finally{DB.sql.close()}
});

test('Telegram rollback closes text mode only after the synthetic snapshot is restored',async()=>{
 const DB=d1(),log=[];let seq=900;
 const env={DB};
 const tg=async(_e,method,body)=>log.push({method,body});
 const send=(id,text)=>onGameUpdate(env,{update_id:++seq,message:{from:{id},chat:{id,type:'private'},text}},tg);
 const last=id=>log.filter(x=>x.method==='sendMessage'&&String(x.body.chat_id)===String(id)).at(-1).body;
 const click=(id,prefix)=>{
  const data=last(id).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(prefix)).callback_data;
  return onGameUpdate(env,{update_id:++seq,callback_query:{id:'q'+seq,from:{id},message:{chat:{id,type:'private'}},data}},tg);
 };
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const account=player({memory:newMemory(),profile:Array(8).fill(null),consentAt:'synthetic',screen:'menu'});
  for(const id of [901,902])DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run(String(id),JSON.stringify({...account,session:'rollback-fixture-'+id}));
  const profiles=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
  const before=profiles();
  for(const id of [901,902]){
   await send(id,'/sandbox');await click(id,'sandbox_start:');
   await send(id,'/test жду '+(id===901?'5':'7')+' минут');
  }
  await send(901,'/sandbox');await click(901,'sandbox_text_enter:');
  await send(901,'/sandbox');await click(901,'sandbox_restore_offer:');
  const snapshots=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1 ORDER BY test_id').all(),rows=snapshots();
  const mode=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_text_v1').get();
  const active=mode();assert.equal(active.enabled,1);
  const second=rows.find(r=>r.test_id!==active.test_id);
  DB.sql.exec("CREATE TRIGGER artificial_restore_outage BEFORE UPDATE ON mlw_sandbox_v1 BEGIN SELECT RAISE(ABORT, 'synthetic outage'); END");
  await click(901,'sandbox_restore:');
  assert.match(last(901).text,/Не удалось завершить восстановление/);
  assert.deepEqual(mode(),active);assert.deepEqual(snapshots(),rows);
  DB.sql.exec('DROP TRIGGER artificial_restore_outage');
  await send(901,'/sandbox');await click(901,'sandbox_restore_offer:');await click(901,'sandbox_restore:');
  assert.match(last(901).text,/снимок восстановлен/);assert.equal(mode().enabled,0);
  assert.equal(snapshots().find(r=>r.test_id===active.test_id).revision,2);
  assert.deepEqual(snapshots().find(r=>r.test_id===second.test_id),second);
  await send(901,'/sandbox');await click(901,'sandbox_erase_offer:');await click(901,'sandbox_erase:');
  assert.match(last(901).text,/копия удалены/);
  assert.deepEqual(snapshots().find(r=>r.test_id===second.test_id),second);
  assert.deepEqual(profiles(),before);
 }finally{DB.sql.close()}
});

test('Opt-in synthetic AI scene, approved dialogue, rejected output and idempotent persistence',async()=>{
 const DB=d1(),log=[],calls=[];let seq=200,mode='valid';
 const env={DB,AI:{run:async(_model,opts)=>{
  const data=JSON.parse(opts.messages[1].content),schema=opts.response_format?.json_schema.properties||{};
  calls.push(data);
  assert.doesNotMatch(JSON.stringify(data),/SECRET RAW|REAL PLAYER|telegram_id|consentAt|synthetic-server-save/);
  if(mode==='error')throw Error('quota exceeded');
  if(schema.candidate)return {response:mode==='invalid'?{candidate:'fabricated',story:'NOT CANON'}:{candidate:data.candidates.find(x=>x.id==='respond:2')?.id??data.candidates[0].id}};
  if(schema.variants)return {response:mode==='invalid'?{variants:data.options.map(()=>99)}:{variants:data.options.map(o=>o.variants.length-1)}};
  if(!opts.response_format)return {response:mode==='fragment'?', Город Вейран, День 1 00:08':'Осмотр местности уже завершён.'};
  if(schema.approved)return {response:{approved:mode!=='reject-draft'}};
  throw Error('Unexpected schema');
 }}};
 const tg=async(_e,method,body)=>log.push({method,body});
 const run=u=>onGameUpdate(env,u,tg),update=text=>({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const msg=text=>run(update(text));
 const last=()=>log.filter(x=>x.method==='sendMessage').at(-1).body;
 const click=data=>run({update_id:++seq,callback_query:{id:'c'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const snap=()=>JSON.parse(DB.sql.prepare('SELECT current FROM mlw_sandbox_v1').get().current);
 try{
  await msg('/start');
  const original=player({memory:newMemory(),confirmed:false,sourceConsent:false,profile:['REAL PLAYER',...Array(7).fill(null)]});
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(original));
  const real=DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
  await msg('/test_ai осматриваюсь');assert.equal(calls.length,0);
  await msg('/sandbox');await click(last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith('sandbox_start:')).callback_data);
  await msg('/test осматриваюсь');assert.equal(calls.length,0);
  const npc=snap().state.simulation.npcs.find(n=>n.id==='n1').name;
  const talk=update('/test_ai говорю '+npc+': «Привет! SECRET RAW»');
  await run(talk);assert.ok(calls.length>=1);assert.match(last().text,/Здравствуй\. Чем могу помочь\?/);assert.match(last().text,/проверенные варианты/);
  const after=snap(),count=calls.length;
  assert.match(after.response,/Здравствуй/);assert.doesNotMatch(after.response,/SECRET RAW/);
  assert.ok(records(after.state.memory).some(r=>r.text.includes('Здравствуй')));
  await run(talk);assert.equal(calls.length,count);assert.deepEqual(snap(),after);
  // Same greeting must not repeat the immediately preceding authored response.
  await msg('/test_ai говорю '+npc+': «Привет! SECRET RAW»');
  const nextDialogue=calls.slice(count).find(c=>c.candidates);
  assert.equal(nextDialogue.intent,'greeting');
  assert.ok(!nextDialogue.candidates.some(c=>c.id==='respond:2'));
  assert.doesNotMatch(last().text,/Здравствуй\. Чем могу помочь\?/);
  await msg('/test_ai говорю '+npc+': «Спасибо! SECRET RAW»');
  const gratitude=calls.filter(c=>c.candidates).at(-1);
  assert.equal(gratitude.intent,'thanks');
  assert.ok(gratitude.candidates.filter(c=>c.action==='respond').every(c=>['respond:0','respond:7'].includes(c.id)));
  mode='invalid';await msg('/test_ai говорю '+npc+': «Привет! SECRET RAW»');assert.match(last().text,/ответ отклонён/);assert.doesNotMatch(last().text,/fabricated|NOT CANON/);
  const invalidBefore=snap(),invalidCount=calls.length;
  await msg('/test_ai неизвестное действие');assert.equal(calls.length,invalidCount);assert.deepEqual(snap(),invalidBefore);
  await msg('/test_ai осматриваюсь');assert.match(last().text,/ответ отклонён/);assert.doesNotMatch(last().text,/NOT CANON/);
  mode='error';await msg('/test_ai осматриваюсь');assert.match(last().text,/ИИ недоступен/);
  mode='valid';await msg('/test_prose осматриваюсь');assert.match(last().text,/Литературный ИИ-черновик/);
  assert.ok(!records(snap().state.memory).some(r=>r.text==='Осмотр местности уже завершён.')); // prose never becomes a fact
  mode='reject-draft';await msg('/test_prose осматриваюсь');assert.match(last().text,/Резервное повествование.*[\s\S]*проверка согласованности не пройдена/);assert.match(last().text,/На равнине ясно\./);assert.doesNotMatch(last().text,/Литературный ИИ-черновик/);
  mode='fragment';const fragmentUpdate=update('/test_prose осматриваюсь');await run(fragmentUpdate);
  assert.match(last().text,/локальная проверка: неполный или неподходящий литературный текст; попыток: 2/);
  assert.doesNotMatch(last().text,/, Город Вейран, День 1 00:08/);
  const fragmentSave=snap(),fragmentCount=calls.length;
  await run(fragmentUpdate);assert.equal(calls.length,fragmentCount);assert.deepEqual(snap(),fragmentSave);
  mode='error';await msg('/test_prose осматриваюсь');assert.match(last().text,/квоты или частоты запросов/);assert.match(last().text,/На равнине ясно\./);
  mode='valid';const cleanUpdate=update('/test_story осматриваюсь');const beforeClean=snap();await run(cleanUpdate);
  const cleanSave=snap(),cleanCalls=calls.length;
  assert.equal(cleanSave.state.simulation.turn,beforeClean.state.simulation.turn+1);
  assert.match(last().text,/Ты завершаешь осмотр местности|Ты заканчиваешь осмотр окрестностей/);
  assert.match(last().text,/В темноте различать детали окружения труднее/);
  assert.doesNotMatch(last().text,/Сейчас тёмное время суток|Литературный ИИ-черновик|Попыток генерации|ИИ: проверенные|Причина:/);
  assert.equal((last().text.match(/На равнине ясно\./g)||[]).length,1);
  await run(cleanUpdate);assert.equal(calls.length,cleanCalls);assert.deepEqual(snap(),cleanSave);
  mode='error';await msg('/test_story осматриваюсь');assert.match(last().text,/Ты снова осматриваешь окрестности/);assert.doesNotMatch(last().text,/В темноте|Температура воздуха|На равнине ясно/);assert.doesNotMatch(last().text,/квоты|резервное повествование|Причина:/i);
  assert.doesNotMatch(JSON.stringify(calls),/SECRET RAW|REAL PLAYER|telegram_id|consentAt|synthetic-server-save/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').get(),real);
 }finally{DB.sql.close()}
});

test('Literary quality gate rejects production fragment, retries once, rejects repeat and quota, preserves facts',async()=>{
 const {completeProse,prosePreview}=await import('./dynamic.js');
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 for(const fragment of [', Город Вейран, День 1 00:08','Город Вейран, День 1 00:08.','Город Вейран, его тихие окрестности.','На площади прозвучал колокол','Погода: ясная.','На площади прозвучал колокол и.','На площади прозвучал колокол. На площади прозвучал колокол.','На площади прозвучал колокол.\nЧто дальше?']){
  assert.equal(completeProse(fragment,'Город Вейран','День 1 00:08'),false,fragment);
 }
 assert.equal(completeProse('На площади прозвучал колокол.','Площадь','День 1 00:08'),true);
 const s=diagnosticFixture(),r=simulateTurn(s,{kind:'talk',npc:'n1',words:'Привет!',},{npcVariant:0}),before=JSON.stringify(s),after=JSON.stringify(r.state);
 let calls=0;
 const valid='Собеседник выслушивает обращение посетителя.';
 const retry=await prosePreview({run:async(_m,o)=>{
  calls++;const data=JSON.parse(o.messages[1].content);
  if(o.response_format?.json_schema.properties.approved)return {response:{approved:true}};
  assert.equal(o.response_format,undefined);return {response:calls===1?', Город Вейран, День 1 00:08':valid};
 }},s,r,{name:'Тест'});
 assert.equal(calls,3);assert.equal(retry.source,'ai');assert.equal(retry.attempts,2);assert.equal(retry.draft,valid);
 calls=0;
 const repeated=await prosePreview({run:async(_m,o)=>{
  calls++;const data=JSON.parse(o.messages[1].content);
  return {response:', Город Вейран, День 1 00:08'};
 }},s,r,{name:'Тест'});
 assert.equal(calls,2);assert.equal(repeated.source,'fallback');assert.equal(repeated.draft,undefined);assert.equal(repeated.reason,'quality');assert.equal(repeated.stage,'validation');
 calls=0;
 const quota=await prosePreview({run:async()=>{calls++;throw Error('quota exceeded')}},s,r,{name:'Тест'});
 assert.equal(calls,1);assert.equal(quota.reason,'quota');assert.equal(quota.stage,'generation');assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify(r.state),after);
 calls=0;
 const noFacts=await prosePreview({run:async()=>{calls++;throw Error('must not run')}},s,simulateTurn(s,{kind:'observe'}),{name:'Тест'});
 assert.equal(noFacts.reason,'no_facts');assert.equal(noFacts.attempts,0);assert.equal(calls,0);
 const cut=await prosePreview({run:async()=>({response:valid,finish_reason:'length'})},s,r,{name:'Тест'});
 assert.equal(cut.reason,'truncated');assert.equal(cut.attempts,2);assert.equal(cut.stage,'generation');
 const malformed=await prosePreview({run:async(_m,o)=>o.response_format?{response:{approved:'yes'}}:{response:valid}},s,r,{name:'Тест'});
 assert.equal(malformed.reason,'schema');assert.equal(malformed.stage,'review');assert.equal(malformed.attempts,2);
});

test('Literary fallback preserves every public event and pending choice without private facts or extra turns',async()=>{
 const {sandboxAITurn,phraseOptions}=await import('./sandbox-ai.js');
 const {diagnosticFixture}=await import('./simulation.js');
 const {sceneFacts}=await import('./narrative.js');
 const fixture=diagnosticFixture();
 const s={...fixture,story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic'};
 const before=JSON.stringify(s);
 s.simulation.events[0].text='PRIVATE_SYNTHETIC_SECRET';
 let calls=0;
 const ai={run:async()=>{calls++;throw Error('quota exceeded')}};
 const r=await sandboxAITurn(s,{kind:'move',destination:'b'},ai,{literary:true});
 assert.equal(r.state.simulation.pending,'e3');
 assert.equal(r.state.simulation.location,'a');
 assert.equal(r.state.simulation.minute,8);
 assert.equal(calls,1);
 for(const fact of sceneFacts(s,r))assert.ok(r.scene.includes(phraseOptions(fact).at(-1)));
 for(const option of r.view.decision.options)assert.ok(r.scene.includes(option.text));
 assert.doesNotMatch(r.scene,/PRIVATE_SYNTHETIC_SECRET/);
 assert.match(r.scene,/Резервное повествование/);
 assert.match(r.scene,/Какое решение принимаешь/);
 assert.equal(r.state.memory.significant_turns,1);
 assert.equal(s.simulation.minute,0);
 assert.equal(JSON.parse(before).simulation.minute,s.simulation.minute);
 await assert.rejects(()=>sandboxAITurn({...s,story_id:'real-story'},{kind:'observe'},ai,{literary:true}),/Synthetic state required/);
 assert.equal(calls,1);
});

test('NPC voice and contextual memory use only the addressed NPC, including archived exchanges',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {dialogueCandidates,sandboxAITurn}=await import('./sandbox-ai.js');
 const {dialogueContext}=await import('./immersion.js');
 const s=diagnosticFixture();
 s.story_id='synthetic-server-save';s.simulation.npcs[0].name='Мира';s.simulation.npcs[0].temperament='outgoing';
 s.simulation.npcs[1].name='Тар';s.simulation.npcs[1].location='a';s.simulation.npcs[1].temperament='neutral';
 const first=simulateTurn(s,{kind:'talk',npc:'n1',words:'Привет! SECRET RAW'},{npcChoice:'respond',npcVariant:2}).state;
 // Move the exchange into permanent archive, as the real memory compactor does.
 first.memory.archive.push({summary:'архив',records:first.memory.recent.splice(0)});
 const [mira,tar]=first.simulation.npcs;
 const plan={options:['respond','observe'],preferred:'respond'};
 const a=dialogueCandidates(first,mira,plan,'greeting'),b=dialogueCandidates(first,tar,plan,'greeting');
 assert.equal(a.context.recent.length,1);
 assert.equal(a.context.recent[0].intent,'greeting');
 assert.equal(a.choices[0].id,'respond:12');
 assert.ok(!a.choices.some(c=>c.id==='respond:2'));
 assert.equal(b.context.recent.length,0);
 assert.ok(!b.choices.some(c=>c.id==='respond:12'));
 assert.notEqual(a.context.style,b.context.style);
 assert.doesNotMatch(JSON.stringify(a),/SECRET RAW/);
 const reserved=dialogueCandidates(first,{...tar,temperament:'reserved'},plan,'question');
 assert.equal(reserved.choices[0].id,'respond:17');
 // Even an explicitly known hidden record is not part of dialogue projection.
 first.memory=appendRecord(first.memory,'hidden_records',{id:'private-test',version:1,game_time:'День 1 00:01',text:'PRIVATE_SYNTHETIC_SECRET',status:'confirmed',visibility:'hidden',refs:[],kind:'dialogue'});
 first.memory=setNpcKnowledge(first.memory,'n1',[...first.memory.npc_memory.n1.known_record_ids,'private-test']);
 assert.doesNotMatch(JSON.stringify(dialogueContext(first,mira)),/PRIVATE_SYNTHETIC_SECRET|SECRET RAW/);
 const before=JSON.stringify(first);
 const r=await sandboxAITurn(first,{kind:'talk',npc:'n1',words:'Привет! SECRET RAW'},{run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);assert.doesNotMatch(JSON.stringify(data),/SECRET RAW|PRIVATE_SYNTHETIC_SECRET/);
  return {response:{candidate:'respond:12'}};
 }});
 assert.match(r.scene,/Снова здравствуй/);
 assert.equal(r.state.simulation.turn,2);
 assert.equal(JSON.stringify(first),before);
 assert.equal(dialogueContext(r.state,r.state.simulation.npcs[0]).history.length,2);
});

test('Atmospheric scene context comes from current public world; prior context cannot leak raw speech',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {simulateTurn}=await import('./simulation.js');
 const {sandboxAITurn}=await import('./sandbox-ai.js');
 const {sceneAtmosphere,sceneContinuity}=await import('./immersion.js');
 const {exactProseQuotes}=await import('./dynamic.js');
 const s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const first=simulateTurn(s,{kind:'talk',npc:'n1',words:'Привет! SECRET RAW'},{npcVariant:0}).state;
 const observed=simulateTurn(first,{kind:'observe'},{npcVariant:0});
 const expected=sceneAtmosphere(observed.view);
 assert.equal(expected.length,2);
 assert.equal(sceneContinuity(first,observed).elapsedMinutes,1);
 assert.ok(sceneContinuity(first,observed).previousKinds.includes('dialogue'));
 let payload;
 const r=await sandboxAITurn(first,{kind:'observe'},{run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);
  assert.doesNotMatch(JSON.stringify(data),/SECRET RAW|Слова игрока|npc_memory/);
  if(!o.response_format){payload=data;return {response:'Над равниной ясное небо.'}}
  return {response:{approved:true}};
 }},{literary:true});
 assert.deepEqual(payload.atmosphere,expected);
 assert.equal(payload.continuity.previousTurn,true);
 assert.equal(payload.continuity.sameLocation,true);
 expected.forEach(line=>assert.ok(r.scene.includes(line)));
 assert.ok(r.scene.includes('Над равниной ясное небо.'));
 assert.equal(r.state.simulation.turn,2);
 assert.equal(exactProseQuotes('Мира ответила: «Слушаю тебя.»',[{text:'Мира: слушает обращение.\n— Слушаю тебя.'}]),true);
 assert.equal(exactProseQuotes('Мира ответила: «Тебе дарят меч.»',[{text:'Мира: слушает обращение.\n— Слушаю тебя.'}]),false);
 assert.equal(exactProseQuotes('Мира ответила: «Новая реплика.',[]),false);
 assert.equal(exactProseQuotes('— Тебе дарят меч.',[]),false);
});

test('New literary prose rejects fabricated direct speech even if reviewer would approve',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {prosePreview}=await import('./dynamic.js');
 const s=diagnosticFixture(),r=simulateTurn(s,{kind:'talk',npc:'n1',words:'Привет!'},{npcVariant:0});
 let reviews=0;
 const p=await prosePreview({run:async(_m,o)=>{
  if(o.response_format){reviews++;return {response:{approved:true}}}
  return {response:'Собеседник произносит: «Я подарю тебе меч.»'};
 }},s,r,{name:'Тест'});
 assert.equal(reviews,0);assert.equal(p.reason,'quality');assert.equal(p.attempts,2);
});

test('Synthetic sensory projection respects weather, daylight, local ecology and actual developed attributes',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {syncDevelopment}=await import('./progression.js');
 const {perceiveLocal,nonverbalCue}=await import('./perception.js');
 const w=compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}));
 const night=perceiveLocal(w).join(' ');
 assert.match(night,/В темноте/);assert.doesNotMatch(night,/постройки|Долинные птицы|Луговые растения/);
 w.location='grove';w.minute=800; // storm in lowlands
 assert.match(perceiveLocal(w).join(' '),/Видимость ограничена.*шум бури/);
 w.minute=400; // rain and daylight
 const rain=perceiveLocal(w).join(' ');
 assert.match(rain,/шум дождя.*запах влажной земли.*Луговые растения/);
 assert.doesNotMatch(rain,/Долинные птицы/);
 w.geography.species.push({id:'secret',name:'СКРЫТАЯ ФАУНА',location:'grove',kind:'fauna',observable:false,population:5,capacity:5,growth:0,stress:[]});
 w.progression.practice.reaction=120;syncDevelopment(w);
 assert.equal(w.combat.player.reaction,34);
 assert.match(perceiveLocal(w).join(' '),/Долинные птицы/);
 assert.doesNotMatch(perceiveLocal(w).join(' '),/СКРЫТАЯ ФАУНА/);
 w.combat.player.stamina=10;assert.doesNotMatch(perceiveLocal(w).join(' '),/Долинные птицы/);
 w.combat.player.stamina=100;
 w.location='port';assert.match(perceiveLocal(w).join(' '),/плеск воды/);assert.doesNotMatch(perceiveLocal(w).join(' '),/Луговые растения|Долинные птицы/);
 const npc=w.npcs[0];w.location='town';w.minute=400;
 assert.match(nonverbalCue(w,npc,'respond',true),/кивает.*реплику разговорным тоном/);
 assert.match(nonverbalCue(w,{...npc,temperament:'reserved'},'respond',true),/поворачивается.*сдержанным тоном/);
 assert.doesNotMatch(nonverbalCue(w,npc,'observe',false),/реплику/);
 w.minute=0;assert.doesNotMatch(nonverbalCue(w,npc,'respond',true),/кивает|поворачивается/);
 assert.equal(nonverbalCue(w,npc,'observe',false),null);
 assert.equal(nonverbalCue(w,{...npc,location:'port'},'respond',true),null);
 assert.equal(nonverbalCue(w,{...npc,transit:{}},'respond',true),null);
});

test('Canonical synthetic perception is linked to confirmed turns, private-free, and absent on interruption',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {simulateTurn}=await import('./simulation.js');
 const {sandboxAITurn}=await import('./sandbox-ai.js');
 const {sceneFacts}=await import('./narrative.js');
 const fixture=()=>({storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))});
 const s=fixture(),before=JSON.stringify(s);
 const observe=await sandboxAITurn(s,{kind:'observe'},{run:async()=>{throw Error('quota exceeded')}},{literary:true});
 const cue=records(observe.state.memory).find(r=>r.id==='turn-1-perception');
 assert.ok(cue);assert.equal(cue.visibility,'player');assert.deepEqual(cue.refs,['turn-1-observation']);assert.match(observe.scene,/В темноте/);
 assert.equal(observe.state.simulation.minute,1);assert.equal(observe.state.memory.significant_turns,1);assert.equal(JSON.stringify(s),before);
 const talk=simulateTurn(observe.state,{kind:'talk',npc:'n1',words:'Привет SECRET RAW'},{npcChoice:'respond',npcVariant:2});
 const nv=records(talk.state.memory).find(r=>r.id==='turn-2-nonverbal');
 assert.ok(nv);assert.deepEqual(nv.refs,['turn-2-reply']);assert.match(nv.text,/реплику разговорным тоном/);
 assert.ok(talk.state.memory.npc_memory.n1.known_record_ids.includes(nv.id));
 assert.doesNotMatch(JSON.stringify(sceneFacts(observe.state,talk)),/SECRET RAW/);
 const blocked=fixture();blocked.simulation.events.push({id:'stop',due:1,text:'Нужно решить',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'yes',text:'Да'},{id:'no',text:'Нет'}]});
 const stopped=simulateTurn(blocked,{kind:'observe'});
 assert.equal(stopped.state.simulation.pending,'stop');assert.ok(!records(stopped.state.memory).some(r=>r.kind==='perception'));
 const noChange=simulateTurn(talk.state,{kind:'menu'});assert.deepEqual(noChange.state,talk.state);
 const real=simulateTurn({...s,story_id:'not-sandbox'},{kind:'observe'});
 assert.ok(!records(real.state.memory).some(r=>r.kind==='perception'));
});

test('Clean story narration combines verified dialogue and environmental facts without draft duplication',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {sandboxAITurn}=await import('./sandbox-ai.js');
 const {sceneFacts}=await import('./narrative.js');
 const {renderCleanScene}=await import('./story-render.js');
 const s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const before=JSON.stringify(s);
 let calls=0;
 const ai={run:async(_m,o)=>{
  calls++;assert.ok(o.response_format,'Clean mode must not call free prose generation');
  const data=JSON.parse(o.messages[1].content);
  assert.doesNotMatch(JSON.stringify(data),/SECRET RAW|PRIVATE_SYNTHETIC/);
  if(o.response_format.json_schema.properties.candidate)return {response:{candidate:'respond:2'}};
  return {response:{variants:data.options.map(x=>x.variants.length-1)}};
 }};
 const talk=await sandboxAITurn(s,{kind:'talk',npc:'n1',words:'Привет! SECRET RAW'},ai,{clean:true});
 const reply=sceneFacts(s,talk).find(r=>r.id.endsWith('-reply'));
 assert.ok(reply);assert.match(talk.scene,/— Здравствуй\. Чем могу помочь\?/);
 assert.equal((talk.scene.match(/— Здравствуй\. Чем могу помочь\?/g)||[]).length,1);
 assert.doesNotMatch(talk.scene,/отвечает обычным тоном|Произносит реплику/);
 assert.match(talk.scene,/Что скажешь или сделаешь дальше\?/);
 assert.doesNotMatch(talk.scene,/SECRET RAW|ИИ:|ИИ-черновик|Попыток генерации/);
 assert.equal(talk.state.simulation.turn,1);assert.equal(JSON.stringify(s),before);
 const r=await sandboxAITurn(talk.state,{kind:'observe'},ai,{clean:true});
 assert.match(r.scene,/В темноте различать детали окружения труднее/);assert.doesNotMatch(r.scene,/Сейчас тёмное время суток/);
 assert.match(r.scene,/Температура воздуха — 16 °C/);assert.match(r.scene,/На равнине ясно/);
 assert.ok(calls>=2);
 const hugeFacts=[{id:'x',text:'Новый важный факт.',kind:'world'},{id:'y',text:'Новый важный факт.',kind:'world'}];
 const mock={...r,view:{...r.view,decision:{text:'Выбери путь',options:[{id:'a',text:'Ждать'},{id:'b',text:'Уйти'}]}}};
 const scene=renderCleanScene(s,mock,hugeFacts);
 // Distinct confirmed events can repeat; only presentation duplication is eliminated.
 assert.equal((scene.match(/Новый важный факт\./g)||[]).length,2);
 assert.match(scene,/Выбери путь[\s\S]*• Ждать[\s\S]*• Уйти/);
 assert.ok(scene.endsWith('Какое решение принимаешь?'));
 await assert.rejects(()=>sandboxAITurn({...s,story_id:'outside-sandbox'},{kind:'observe'},ai,{clean:true}),/Synthetic state required/);
});

test('Natural text intent preserves speech, recognizes bounded alternative wording and never executes a compound intention',async()=>{
 const {parseTextIntent}=await import('./intent.js');
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const s=diagnosticFixture();s.simulation.npcs[0].name='Мира';s.simulation.npcs[0].aliases=['мире'];
 const snapshot=JSON.stringify(s);
 assert.deepEqual(parseTextIntent(s,'Осматриваю окрестности.'),{kind:'observe'});
 assert.deepEqual(parseTextIntent(s,'Подожду пять минут'),{kind:'wait',minutes:5});
 assert.deepEqual(parseTextIntent(s,'Жду час'),{kind:'wait',minutes:60});
 assert.deepEqual(parseTextIntent(s,'Где я?'),{kind:'query',query:'location'});
 assert.deepEqual(parseTextIntent(s,'Говорю Мире: Привет, как дела?'),{kind:'talk',npc:'n1',words:'Привет, как дела?'});
 assert.deepEqual(parseTextIntent(s,'Спрашиваю Мире: «Можно потом идти и ждать?»'),{kind:'talk',npc:'n1',words:'Можно потом идти и ждать?'});
 for(const raw of ['Осматриваюсь, затем жду пять минут','Осматриваюсь и жду 5 минут','Не осматриваюсь','Если будет время, жду 5 минут','Хочу телепортироваться','Говорю неизвестному: Привет','Жду двадцать часов и осматриваюсь','/new','[ООС: тест]','Говорю Мире: «Привет']){
  assert.equal(parseTextIntent(s,raw).kind,'clarify',raw);
 }
 assert.equal(JSON.stringify(s),snapshot);
 const pending=simulateTurn(s,{kind:'wait',minutes:30}).state;
 assert.equal(pending.simulation.pending,'e3');
 assert.deepEqual(parseTextIntent(pending,'Выбираю 2'),{kind:'choose',option:'b'});
 assert.deepEqual(parseTextIntent(pending,'Выбираю Вариант A'),{kind:'choose',option:'a'});
 assert.equal(parseTextIntent(pending,'Осматриваю окрестности').kind,'clarify');
 assert.equal(parseTextIntent(pending,'Инвентарь').kind,'query');
});

test('Ordinary-text Telegram sandbox: explicit activation, queries, durable natural acts, exit, stale updates and profile isolation',async()=>{
 const DB=d1(),log=[];let seq=500,aiCalls=0;
 const env={DB,AI:{run:async()=>{aiCalls++;throw Error('must not send data')}}};
 const run=u=>onGameUpdate(env,u,async(_e,method,body)=>{if(method==='sendMessage')log.push(body)});
 const update=text=>({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const msg=text=>run(update(text));
 const click=(data,request=++seq)=>run({update_id:request,callback_query:{id:'q'+request,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const last=()=>log.at(-1);
 const button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const snap=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get();
 const mode=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_text_v1').get();
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,section:0,memory:newMemory()})));
  const before=real();
  await msg('/sandbox');await click(button('sandbox_start:'));
  await msg('Осматриваюсь');assert.match(last().text,/История не запущена/);
  assert.equal(JSON.parse(snap().current).state.simulation.turn,0);
  await msg('/sandbox');const enable=button('sandbox_text_enter:');
  const initial=snap();await click(enable);const started=seq;
  assert.equal(mode().enabled,1);assert.deepEqual(snap(),initial);
  await msg('Где я?');assert.match(last().text,/Игровое время не изменилось/);assert.deepEqual(snap(),initial);
  await msg('Осматриваюсь и жду пять минут');assert.match(last().text,/несколько действий/);assert.deepEqual(snap(),initial);
  const first=update('Осматриваю окресности');await run(first);
  assert.match(last().text,/Тестовый ход сохранён/);
  const observed=snap();assert.equal(JSON.parse(observed.current).state.simulation.turn,1);
  await run(first);assert.deepEqual(snap(),observed);
  await msg('Подожду пять минут');const current=snap();assert.equal(JSON.parse(current.current).state.simulation.minute,6);
  await msg('Сколько у меня денег?');assert.match(last().text,/Средства:/);assert.deepEqual(snap(),current);
  await msg('Куда могу пойти?');assert.match(last().text,/Известные маршруты/);assert.deepEqual(snap(),current);
  await msg('Что продают?');assert.match(last().text,/Местные предложения/);assert.deepEqual(snap(),current);
  const oldMode=mode().request;
  await msg('/menu');assert.equal(mode().enabled,0);assert.deepEqual(snap(),current);
  const {serverSave}=await import('./server-save.js');
  const store=serverSave(DB,{owner:{id:'42',session:JSON.parse(real().state).session}});
  const raced=await store.commit(current.test_id,current.revision,++seq,{kind:'observe'},{clean:true,modeRequest:oldMode});
  assert.equal(raced.status,'conflict');assert.deepEqual(snap(),current);
  await click(enable,started);assert.equal(mode().enabled,0); // replay cannot reopen
  await msg('Осматриваюсь');assert.deepEqual(snap(),current);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));assert.equal(mode().enabled,1);
  await msg('/new');assert.equal(mode().enabled,0);
  await msg('Тестовый персонаж | 22');assert.equal(JSON.parse(real().state).profile[0],'Тестовый персонаж | 22');
  assert.deepEqual(snap(),current);assert.equal(aiCalls,0);
  // Profile changed only by the explicitly requested profile action.
  assert.equal(JSON.parse(before.state).memory.significant_turns,0);assert.equal(JSON.parse(real().state).memory.significant_turns,0);
  await msg('/menu');await msg('/sandbox');await click(button('sandbox_text_enter:'));
  await msg('/sandbox');await click(button('sandbox_erase_offer:'));await click(button('sandbox_erase:'));
  assert.equal(mode().enabled,0);assert.equal(snap().current,'');
  await msg('/delete_data');await click(button('delete_confirm'));await click(button('delete_execute'));
  assert.equal(mode(),undefined);assert.equal(snap(),undefined);
 }finally{DB.sql.close()}
});

test('Reported observation typo in Telegram: bounded spelling variants, not guessed actions or changed speech',async()=>{
 const {parseTextIntent}=await import('./intent.js');
 const {diagnosticFixture}=await import('./simulation.js');
 const s=diagnosticFixture();s.simulation.npcs[0].name='Мира';s.simulation.npcs[0].aliases=['мире'];
 for(const phrase of ['Осматриваю окресности','Осматриваю окрестности','Осматриваю окретности','Внимательно осматриваю окресности','Осматриваю местность','Оглядываюсь']){
  assert.deepEqual(parseTextIntent(s,phrase),{kind:'observe'},phrase);
 }
 for(const phrase of ['Не осматриваю окресности','Осматриваю окресности и жду пять минут','Осматриваю окресности; иду в город','Атакую окресности','Покупаю окресности','Осматриваю неизвестное']){
  assert.equal(parseTextIntent(s,phrase).kind,'clarify',phrase);
 }
 assert.deepEqual(parseTextIntent(s,'Говорю Мире: «Осматриваю окресности»'),{kind:'talk',npc:'n1',words:'Осматриваю окресности'});
});

test('Explicit sequences re-resolve each step, stop before decisions and never advance an unconfirmed later act',async()=>{
 const {parseTextSequence}=await import('./intent.js');
 const {runTextSequence}=await import('./sequence.js');
 const {diagnosticFixture}=await import('./simulation.js');
 const s=diagnosticFixture();s.story_id='synthetic-server-save';
 s.simulation.locations[1].name='Архив';s.simulation.npcs[1].name='Смотритель';
 const untouched=JSON.stringify(s);
 assert.deepEqual(parseTextSequence('Сначала осматриваюсь, затем жду пять минут'),{kind:'sequence',steps:['осматриваюсь','жду пять минут']});
 assert.equal(parseTextSequence('Осматриваюсь и жду пять минут'),null);
 assert.equal(parseTextSequence('Осматриваюсь; жду минуту; жду час; осматриваюсь').kind,'clarify');
 assert.equal(parseTextSequence('Говорю Мире: Привет, потом жду 5 минут').kind,'clarify');
 assert.deepEqual(parseTextSequence('Осматриваюсь, затем говорю Мире: «Жду; потом вернусь»').steps,['Осматриваюсь','говорю Мире: «Жду; потом вернусь»']);
 const r=await runTextSequence(s,['осматриваюсь','иду в архив','выбираю 2']);
 assert.equal(r.state.simulation.pending,'e3');assert.equal(r.state.simulation.minute,8);
 assert.equal(r.state.simulation.location,'a');assert.equal(r.state.simulation.turn,2);
 assert.match(r.scene,/Обработано 2 из 3 действий/);assert.match(r.scene,/отдельное решение/);
 assert.ok(r.scene.endsWith('Какое решение принимаешь?'));assert.doesNotMatch(r.scene,/Что делаешь дальше\?/);
 const blocked=await runTextSequence(r.state,['выбираю 2','осматриваюсь']);
 assert.equal(blocked.changed,false);assert.equal(blocked.state,r.state);
 const partial=await runTextSequence(s,['осматриваюсь','иду в неизвестное место','жду 5 минут']);
 assert.equal(partial.state.simulation.turn,1);assert.match(partial.scene,/1 из 3/);
 const noStart=await runTextSequence(s,['покупаю неизвестное','осматриваюсь']);assert.equal(noStart.changed,false);
 assert.equal(JSON.stringify(s),untouched);
 // The NPC is only reachable AFTER movement, so parsing against the initial
 // location would fail. The sequence must re-resolve against the next state.
 const open=structuredClone(s);open.simulation.events=[];
 const moved=await runTextSequence(open,['иду в архив','говорю Смотритель: «Привет!»','жду пять минут']);
 assert.equal(moved.state.simulation.location,'b');assert.equal(moved.state.simulation.minute,11);
 assert.equal(moved.state.simulation.turn,2);
 assert.match(moved.scene,/Ответ собеседника требует нового действия/);
 assert.ok(records(moved.state.memory).some(x=>x.id==='turn-2-words'&&x.text==='Слова игрока: Привет!'));
 await assert.rejects(()=>runTextSequence({...s,story_id:'real-story'},['осматриваюсь','жду 5 минут']),/Invalid synthetic sequence/);
});

test('Telegram AI text mode requires consent, guards raw speech, atomically saves and restores an entire sequence',async()=>{
 const DB=d1(),log=[],calls=[];let seq=900,error=false;
 const env={DB,AI:{run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);calls.push(data);
  assert.doesNotMatch(JSON.stringify(data),/RAW SECRET|REAL PROFILE|synthetic-server-save|telegram_id|consentAt/);
  if(error)throw Error('quota exceeded');
  if(data.candidates)return {response:{candidate:data.candidates[0].id}};
  if(data.options)return {response:{variants:data.options.map(()=>0)}};
  throw Error('unexpected model call');
 }}};
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const update=text=>({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const msg=text=>run(update(text));
 const click=(data,request=++seq)=>run({update_id:request,callback_query:{id:'x'+request,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const row=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get();
 const snap=()=>JSON.parse(row().current);
 const mode=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_text_v1').get();
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));
  await msg('/sandbox');await click(button('sandbox_ai_offer:'));const confirm=button('sandbox_ai_enter:');
  assert.match(last().text,/Исходные слова, анкета и скрытая память не передаются/);
  assert.equal(mode(),undefined);const initial=row();
  await msg('Осматриваюсь');assert.deepEqual(row(),initial);assert.equal(calls.length,0);
  await click(confirm);const confirmRequest=seq;assert.equal(mode().enabled,2);assert.deepEqual(row(),initial);
  await msg('Где я?');assert.equal(calls.length,0);assert.deepEqual(row(),initial);
  const chain=update('Осматриваюсь, затем жду пять минут');await run(chain);
  const saved=row(),after=snap();assert.doesNotMatch(last().text,/Обработано шагов|Шаг [12]|Обработано 2 из 2/);assert.match(last().text,/Проходит 5 минут/);
  assert.equal(after.state.simulation.turn,2);assert.equal(after.state.simulation.minute,6);
  assert.equal(after.revision,1);assert.equal(saved.previous,initial.current);
  assert.ok(calls.length>0);const called=calls.length;
  await run(chain);assert.deepEqual(row(),saved);assert.equal(calls.length,called);
  const npc=after.state.simulation.npcs.find(n=>n.location===after.state.simulation.location&&!n.transit).name;
  await msg('Говорю '+npc+': «Привет! RAW SECRET»');
  assert.ok(calls.some(c=>c.candidates));assert.doesNotMatch(last().text,/RAW SECRET/);
  error=true;const beforeFallback=snap();
  await msg('Осматриваюсь');assert.match(last().text,/Тестовый ход сохранён/);
  assert.equal(snap().state.simulation.turn,beforeFallback.state.simulation.turn+1);
  assert.doesNotMatch(last().text,/quota|Литературный ИИ-черновик/);
  await msg('/sandbox');const beforeRestore=snap();
  await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.equal(mode().enabled,0);assert.equal(snap().state.simulation.turn,beforeRestore.state.simulation.turn-1);
  await click(confirm,confirmRequest);assert.equal(mode().enabled,0);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));
  const noAI=calls.length,pre=snap();
  await msg('Осматриваюсь, затем жду две минуты');assert.equal(calls.length,noAI);assert.equal(snap().state.simulation.turn,pre.state.simulation.turn+2);
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.deepEqual(snap().state,pre.state);assert.equal(mode().enabled,0);
  // Revoke while the first AI request is in flight. The sequence must not
  // make a second provider call or commit even the already simulated step.
  await msg('/sandbox');await click(button('sandbox_ai_offer:'));await click(button('sandbox_ai_enter:'));
  const beforeExit=row();let signal,release,lateCalls=0;
  const started=new Promise(resolve=>{signal=resolve}),gate=new Promise(resolve=>{release=resolve});
  env.AI={run:async(_m,o)=>{lateCalls++;signal();await gate;const data=JSON.parse(o.messages[1].content);return {response:{variants:data.options.map(()=>0)}}}};
  const inFlight=msg('Осматриваюсь, затем осматриваюсь');
  await started;await msg('/menu');release();await inFlight;
  assert.equal(lateCalls,1);assert.equal(mode().enabled,0);assert.deepEqual(row(),beforeExit);
  assert.match(last().text,/Ход не записан/);
  assert.deepEqual(real(),original);
 }finally{DB.sql.close()}
});

test('Continuous literary sequence suppresses unchanged surroundings but retains time, actual observation and memory',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {runTextSequence}=await import('./sequence.js');
 const s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const original=JSON.stringify(s);
 const count=(text,re)=>(text.match(re)||[]).length;
 let calls=0;
 const ai={run:async(_m,o)=>{
  calls++;const data=JSON.parse(o.messages[1].content);
  assert.ok(data.options);
  return {response:{variants:data.options.map(x=>x.variants.length-1)}};
 }};
 const sequence=await runTextSequence(s,['осматриваюсь','жду пять минут'],{useAI:true,ai});
 assert.equal(sequence.state.simulation.turn,2);assert.equal(sequence.state.simulation.minute,6);
 assert.equal(calls,1);assert.match(sequence.scene,/Ты завершаешь осмотр местности/);
 assert.match(sequence.scene,/День 1 00:00 → День 1 00:06/);
 assert.match(sequence.scene,/Проходит 5 минут\./);
 assert.equal(count(sequence.scene,/Температура воздуха/g),1);
 assert.equal(count(sequence.scene,/темноте|Сейчас темно/gi),1);
 assert.equal(count(sequence.scene,/Что делаешь дальше\?/g),1);
 assert.doesNotMatch(sequence.scene,/Обработано шагов|Шаг [123]|ИИ-черновик/);
 const repeated=await runTextSequence(s,['осматриваюсь','осматриваюсь','осматриваюсь']);
 assert.equal(repeated.state.simulation.turn,3);
 assert.equal(count(repeated.scene,/На равнине ясно/g),1);
 assert.equal(count(repeated.scene,/Ты снова осматриваешь окрестности/g),2);
 assert.equal(count(repeated.scene,/темноте|Сейчас темно/gi),1);
 assert.equal(records(repeated.state.memory).filter(x=>x.id.endsWith('-observation')).length,3);
 assert.equal(records(repeated.state.memory).filter(x=>x.id.endsWith('-nature')).length,3);
 const reverse=await runTextSequence(s,['жду пять минут','осматриваюсь']);
 assert.equal(count(reverse.scene,/темноте|Сейчас темно/gi),1);
 assert.equal(JSON.stringify(s),original);
});

test('Continuous narrative keeps repeated genuine events, changed conditions, exact decisions and hidden facts isolated',async()=>{
 const {diagnosticFixture}=await import('./simulation.js');
 const {runTextSequence}=await import('./sequence.js');
 const {renderContinuousScene}=await import('./story-render.js');
 const s=diagnosticFixture();s.story_id='synthetic-server-save';
 s.simulation.events=[{id:'bell1',due:2,text:'Прозвучал колокол.',kind:'world',visibility:'player',done:false,witnesses:[]},{id:'bell2',due:4,text:'Прозвучал колокол.',kind:'world',visibility:'player',done:false,witnesses:[]},{id:'private',due:3,text:'PRIVATE_SYNTHETIC',kind:'world',visibility:'hidden',done:false,witnesses:[]}];
 const r=await runTextSequence(s,['жду две минуты','жду две минуты']);
 assert.equal((r.scene.match(/Прозвучал колокол\./g)||[]).length,2);
 assert.doesNotMatch(r.scene,/PRIVATE_SYNTHETIC/);
 assert.equal(r.state.simulation.minute,4);
 const f=(location,minute,daylight,temp,weather,terrain,cue,decision=null)=>{
  const view={location,time:'День 1 00:0'+minute,geography:{calendar:{daylight},weather:{temperature:temp,name:weather},terrain},decision};
  const result={view,state:{simulation:{location,minute}}};
  const facts=[{id:'turn-'+minute+'-nature',kind:'world',text:'Погода: '+weather+'. Местность: '+terrain+'.'},{id:'turn-'+minute+'-perception',kind:'perception',text:cue}];
  return {before:{simulation:{location:minute===3?'A':location,minute:minute-1}},result,facts,wording:facts.map(x=>x.text),input:{kind:'observe'}};
 };
 const choice={text:'Нужно решить.',options:[{id:'a',text:'Ждать'},{id:'b',text:'Вернуться'}]};
 const scene=renderContinuousScene({location:'A',time:'День 1 00:00'},[
  f('A',1,false,16,'Ясно','Равнина','В темноте различать детали окружения труднее.'),
  f('A',2,true,18,'Дождь','Равнина','Слышен шум дождя.'),
  f('B',3,true,18,'Дождь','Лес','Слышен шум дождя.',choice)
 ]);
 assert.match(scene,/A → B/);assert.match(scene,/16 °C/);assert.equal((scene.match(/18 °C/g)||[]).length,2);
 assert.match(scene,/Сейчас светло/);assert.match(scene,/Местность: Лес/);
 assert.equal((scene.match(/Слышен шум дождя\./g)||[]).length,2);
 assert.ok(scene.endsWith('Какое решение принимаешь?'));assert.match(scene,/• Ждать[\s\S]*• Вернуться/);
 assert.doesNotMatch(scene,/Что делаешь дальше\?/);
});

test('Contextual narration across turns reports actual dawn, weather and new local perceptions without repeating prior descriptions',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {simulateTurn}=await import('./simulation.js');
 const {renderContextScene,validNarrationContext}=await import('./story-render.js');
 const {storyPhraseOptions}=await import('./sandbox-ai.js');
 const {sceneFacts}=await import('./narrative.js');
 const {runTextSequence}=await import('./sequence.js');
 let s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const original=s,firstState=JSON.stringify(s);
 let context=null;
 const act=input=>{
  const result=simulateTurn(s,input);
  const facts=sceneFacts(s,result);
  const rendered=renderContextScene(simulateTurn(s,{kind:'menu'}).view,[{before:s,result,facts,wording:facts.map(r=>storyPhraseOptions(r)[0]),input}],{context,sequence:false});
  assert.ok(validNarrationContext(rendered.context,result.state));
  s=result.state;context=rendered.context;return rendered.scene;
 };
 const first=act({kind:'observe'});assert.match(first,/Температура воздуха — 16 °C/);assert.match(first,/В темноте/);assert.match(first,/На равнине ясно/);
 assert.equal(JSON.stringify(original),firstState);
 const again=act({kind:'wait',minutes:5});assert.match(again,/Проходит 5 минут/);assert.doesNotMatch(again,/Температура воздуха|темно|На равнине ясно/gi);
 const repeat=act({kind:'observe'});assert.match(repeat,/Ты снова осматриваешь окрестности/);assert.doesNotMatch(repeat,/Температура воздуха|темно|На равнине ясно/gi);
 const dawn=act({kind:'wait',minutes:360});assert.match(dawn,/Рассвело\. Температура воздуха — 20 °C\. Погода изменилась: Дождь\./);assert.match(dawn,/Проходит 6 часов/);
 const rain=act({kind:'observe'});assert.match(rain,/При дневном свете различимы постройки поселения\. Слышен шум дождя/);assert.doesNotMatch(rain,/Рассвело|Температура воздуха|Погода изменилась/);
 const seq=await runTextSequence(s,['осматриваюсь','жду пять минут'],{context});
 assert.match(seq.scene,/Ты снова осматриваешь окрестности/);assert.doesNotMatch(seq.scene,/Температура воздуха|Слышен шум дождя/);
 assert.ok(validNarrationContext(seq.narration,seq.state));assert.ok(!validNarrationContext(seq.narration,s));
 assert.ok(!validNarrationContext(context,{...s,story_id:'real-story'}));
 assert.ok(!validNarrationContext({...context,perception:'x'.repeat(2001)},s));
 // A departure resets local description, including previously known darkness.
 s=original;context=null;act({kind:'observe'});
 const journey=act({kind:'move',destination:'port'});
 assert.match(journey,/Город Вейран → Поселение Эльвар/);
 assert.match(journey,/Ты добираешься до места назначения: Поселение Эльвар/);
 assert.match(journey,/Температура воздуха/);assert.match(journey,/В темноте/);
 assert.equal(context.location,'port');assert.equal(context.observed,false);
 const newSite=act({kind:'observe'});assert.doesNotMatch(newSite,/Ты снова осматриваешь/);
 assert.equal(context.observed,true);
 // A stale context cannot suppress descriptions after a different snapshot.
 const staleResult=simulateTurn(original,{kind:'observe'}),staleFacts=sceneFacts(original,staleResult);
 const fresh=renderContextScene(simulateTurn(original,{kind:'menu'}).view,[{before:original,result:staleResult,facts:staleFacts,input:{kind:'observe'}}],{context,sequence:false});
 assert.match(fresh.scene,/Температура воздуха/);

});

test('Narrative context is revision-bound, survives D1 reads and rollback, resets on diagnostic turns and never touches real player',async()=>{
 const DB=d1(),log=[];let seq=1200;
 const env={DB};
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const update=text=>({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const msg=text=>run(update(text));
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'n'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const row=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get(),snap=()=>JSON.parse(row().current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));assert.equal(snap().narration,undefined);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));
  const first=update('Осматриваюсь');await run(first);const observed=snap(),initialRow=row();
  assert.equal(observed.narration.turn,1);assert.equal(observed.narration.observed,true);assert.match(last().text,/Температура воздуха/);
  await run(first);assert.deepEqual(row(),initialRow);assert.ok(last().text.includes(observed.response));
  await msg('Где я?');assert.deepEqual(row(),initialRow);
  await msg('Неизвестное действие');assert.deepEqual(row(),initialRow);
  await msg('Жду пять минут');const waited=snap();assert.equal(waited.narration.turn,2);assert.match(last().text,/Проходит 5 минут/);assert.doesNotMatch(last().text,/Температура воздуха|В темноте|На равнине ясно/);
  // A new server object and a different input mode still read the same snapshot.
  await msg('/menu');await msg('/sandbox');await click(button('sandbox_text_enter:'));
  await msg('Осматриваюсь, затем жду пять минут');const chain=snap();assert.equal(chain.narration.turn,4);assert.match(last().text,/Ты снова осматриваешь окрестности/);assert.doesNotMatch(last().text,/Температура воздуха|В темноте|На равнине ясно/);
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.deepEqual(snap().narration,waited.narration);assert.deepEqual(snap().state,waited.state);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));await msg('Снова осматриваюсь');assert.match(last().text,/Ты снова осматриваешь окрестности/);assert.doesNotMatch(last().text,/Температура воздуха/);assert.equal(snap().state.simulation.minute,waited.state.simulation.minute+1);
  await msg('/menu');await msg('/test осматриваюсь');assert.equal(snap().narration,undefined);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));await msg('Осматриваюсь');assert.match(last().text,/Температура воздуха/);
  assert.doesNotMatch(JSON.stringify(snap().narration),/REAL PROFILE|Исходные слова/);assert.deepEqual(real(),original);
 }finally{DB.sql.close()}
});

test('Explicit repeated observation from Telegram is recognized without replaying the previous action',async()=>{
 const {parseTextIntent,sequenceStep}=await import('./intent.js');
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const s=diagnosticFixture();s.simulation.npcs[0].name='Мира';
 const waited=simulateTurn(s,{kind:'wait',minutes:5}).state;
 const before=JSON.stringify(waited);
 for(const phrase of ['Снова осматриваюсь','Ещё раз осматриваюсь!','Вновь оглядываюсь по сторонам','Повторно осматриваю окрестности','Осматриваюсь снова','Снова осматриваюсь вокруг','Снова осматриваю окресности']){
  assert.deepEqual(parseTextIntent(waited,phrase),{kind:'observe'},phrase);
  assert.deepEqual(sequenceStep(waited,phrase),{kind:'observe'},phrase);
 }
 const result=simulateTurn(waited,parseTextIntent(waited,'Снова осматриваюсь'));
 assert.equal(result.state.simulation.minute,6);assert.equal(result.state.simulation.turn,2);
 for(const phrase of ['Снова','Повтори','Снова жду','Снова покупаю','Снова атакую','Не осматриваюсь снова','Снова осматриваюсь и жду пять минут','Снова осматриваюсь, затем иду в архив','Если безопасно, снова осматриваюсь']){
  assert.equal(parseTextIntent(waited,phrase).kind,'clarify',phrase);
 }
 assert.deepEqual(parseTextIntent(waited,'Говорю Мира: «Снова осматриваюсь»'),{kind:'talk',npc:'n1',words:'Снова осматриваюсь'});
 const pending=simulateTurn(s,{kind:'wait',minutes:8}).state;
 assert.equal(parseTextIntent(pending,'Снова осматриваюсь').kind,'clarify');
 const combat=structuredClone(waited);combat.simulation.combat={status:'active'};
 assert.equal(parseTextIntent(combat,'Снова осматриваюсь').kind,'clarify');
 assert.equal(JSON.stringify(waited),before);
});

test('Synthetic NPC commitments are individual, causal, archived, bounded and never execute player decisions',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {openCommitments}=await import('./conversation.js');
 const {dialogueContext}=await import('./immersion.js');
 const {sceneFacts}=await import('./narrative.js');
 const base=diagnosticFixture();base.story_id='synthetic-server-save';base.simulation.events=[];
 Object.assign(base.simulation.npcs[0],{name:'Мира',temperament:'outgoing'});
 Object.assign(base.simulation.npcs[1],{name:'Тар',location:'a',temperament:'outgoing'});
 const speak=(s,words,npc='n1',extra={})=>simulateTurn(s,{kind:'talk',npc,words},{npcVariant:0,...extra});
 const act=(s,input)=>simulateTurn(s,input);
 const facts=(s,r)=>sceneFacts(s,r).map(x=>x.text).join('\n');
 const original=JSON.stringify(base);
 let r=speak(base,'Давай встретимся здесь через пять минут');const agreed=r.state;
 assert.match(facts(base,r),/Договорились.*00:06/);
 const open=s=>openCommitments(s.memory,s.simulation.npcs[0]);
 assert.equal(open(agreed).length,1);assert.equal(open(agreed)[0].due,6);
 assert.equal(openCommitments(agreed.memory,agreed.simulation.npcs[1]).length,0);
 assert.deepEqual(act(agreed,{kind:'menu'}).state,agreed);
 r=speak(agreed,'Я пришёл на встречу');assert.match(facts(agreed,r),/рано/);assert.equal(open(r.state).length,1);
 r=speak(agreed,'О чём мы договорились?','n2');assert.match(facts(agreed,r),/Открытых договорённостей.*нет/);
 assert.equal(open(r.state).length,1);
 r=speak(agreed,'Давай встретимся здесь через десять минут');assert.equal(open(r.state)[0].due,6);
 r=act(agreed,{kind:'wait',minutes:5});assert.equal(r.state.simulation.minute,6);assert.equal(r.state.simulation.turn,2);
 assert.match(facts(agreed,r),/Сейчас удобно поговорить/);
 const reminded=r.state;assert.equal(open(reminded).length,1);
 r=act(reminded,{kind:'wait',minutes:1});assert.doesNotMatch(facts(reminded,r),/Сейчас удобно поговорить/);
 r=speak(reminded,'Я пришёл на встречу');assert.match(facts(reminded,r),/мы встретились/);assert.equal(open(r.state).length,0);
 assert.ok(records(r.state.memory).some(x=>x.kind==='agreement'&&x.refs.includes(open(agreed)[0].id)));
 r=act(agreed,{kind:'wait',minutes:11});assert.match(facts(agreed,r),/Срок встречи.*истёк/);assert.equal(open(r.state).length,0);
 r=speak(agreed,'Отменяю встречу');assert.equal(open(r.state).length,0);
 r=speak(base,'Обещаю поговорить позже');const promised=r.state;assert.equal(open(promised)[0].kind,'promise');
 promised.memory.archive.push({summary:'архив',records:promised.memory.recent.splice(0)});
 r=speak(promised,'О чём мы договорились?');assert.match(facts(promised,r),/обещание продолжить разговор/);
 r=speak(r.state,'Продолжим разговор');assert.equal(open(r.state).length,0);
 assert.ok(records(r.state.memory).some(x=>x.kind==='agreement'&&x.text.includes('выполнено')));
 assert.equal(dialogueContext(r.state,r.state.simulation.npcs[0]).history[0].intent,'continue');
 r=speak(base,'Не обещаю поговорить позже');assert.equal(open(r.state).length,0);
 const unwilling=structuredClone(base);unwilling.simulation.npcs[0].temperament='reserved';
 r=speak(unwilling,'Давай встретимся здесь через пять минут');assert.equal(open(r.state).length,0);
 const real=structuredClone(base);real.story_id='not-synthetic';
 r=speak(real,'Обещаю поговорить позже');assert.equal(open(r.state).length,0);
 assert.equal(JSON.stringify(base),original);
});

test('Telegram ordinary dialogue persists agreement, initiative, promise and rollback only in synthetic D1 row',async()=>{
 const DB=d1(),log=[];let seq=1450;
 const run=u=>onGameUpdate({DB},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'c'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const row=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get(),snap=()=>JSON.parse(row().current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));await msg('/sandbox');await click(button('sandbox_text_enter:'));
  const name=snap().state.simulation.npcs[0].name, say=text=>msg('Говорю '+name+': '+text);
  await say('Давай встретимся здесь через пять минут');assert.match(last().text,/Договорились/);
  const scheduled=snap();
  await msg('Жду пять минут');assert.match(last().text,/Сейчас удобно поговорить/);
  const reminder=snap();
  await say('Я пришёл на встречу');assert.match(last().text,/мы встретились/);
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.deepEqual(snap().state,reminder.state);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));
  await say('Я пришёл на встречу');assert.match(last().text,/мы встретились/);
  await say('Обещаю поговорить позже');assert.match(last().text,/Буду помнить/);
  await say('Продолжим разговор');assert.match(last().text,/Слово сдержано/);
  assert.equal(scheduled.state.simulation.minute,1);assert.deepEqual(real(),original);
  assert.doesNotMatch(JSON.stringify(snap()),/REAL PROFILE/);
 }finally{DB.sql.close()}
});

test('Contextual AI dialogue stays inside engine decisions and initiative cannot cross location or a pending choice',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {sandboxAITurn}=await import('./sandbox-ai.js');
 const {openCommitments}=await import('./conversation.js');
 const s=diagnosticFixture();s.story_id='synthetic-server-save';s.simulation.events=[];
 Object.assign(s.simulation.npcs[0],{name:'Мира',temperament:'outgoing'});
 const calls=[];
 const ai={run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);calls.push(data);
  if(data.candidates)return {response:{candidate:data.candidates.find(c=>c.action==='respond').id}};
  return {response:{variants:[]}};
 }};
 const talk=(state,words)=>sandboxAITurn(state,{kind:'talk',npc:'n1',words},ai,{clean:true});
 const promised=await talk(s,'Обещаю поговорить позже');
 assert.match(promised.scene,/Буду помнить/);
 const done=await talk(promised.state,'Продолжим разговор');
 assert.match(done.scene,/Слово сдержано/);
 assert.ok(!openCommitments(done.state.memory,done.state.simulation.npcs[0]).length);
 assert.ok(calls.some(x=>x.intent==='continue'&&x.context.recent.some(v=>v.intent==='promise')));
 assert.doesNotMatch(JSON.stringify(calls),/Слова игрока:|synthetic-server-save|consentAt|known_record_ids|mlw-dialogue:/);
 const meeting=simulateTurn(s,{kind:'talk',npc:'n1',words:'Давай встретимся здесь через пять минут'}).state;
 const away=structuredClone(meeting);away.simulation.npcs[0].location='b';
 const waited=simulateTurn(away,{kind:'wait',minutes:5});
 assert.ok(!records(waited.state.memory).some(r=>r.kind==='initiative'));
 const interrupted=structuredClone(meeting);
 interrupted.simulation.events=[{id:'choice',due:6,text:'Требуется выбор.',kind:'decision',visibility:'player',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];
 const blocked=simulateTurn(interrupted,{kind:'wait',minutes:10});
 assert.equal(blocked.state.simulation.minute,6);assert.equal(blocked.state.simulation.pending,'choice');
 assert.ok(!records(blocked.state.memory).some(r=>r.kind==='initiative'));
 assert.deepEqual(simulateTurn(blocked.state,{kind:'wait',minutes:1}).state,blocked.state);
});

test('Long-term NPC emotions: individual verified trust, daily anti-farming, archive, grievance and slow reconciliation',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {emotionalHistory}=await import('./emotional-memory.js');
 const {sceneFacts}=await import('./narrative.js');
 const s=diagnosticFixture();s.story_id='synthetic-server-save';s.simulation.events=[];
 Object.assign(s.simulation.npcs[0],{name:'Мира',temperament:'outgoing'});
 Object.assign(s.simulation.npcs[1],{name:'Тар',location:'a',temperament:'outgoing'});
 const original=JSON.stringify(s);
 let state=s,last='';
 const say=(words,id='n1',options={})=>{
  const result=simulateTurn(state,{kind:'talk',npc:id,words},{npcVariant:0,...options});
  last=sceneFacts(state,result).map(r=>r.text).join('\n');state=result.state;return last;
 };
 const wait=minutes=>{state=simulateTurn(state,{kind:'wait',minutes}).state};
 const n=()=>state.simulation.npcs[0],h=()=>emotionalHistory(state.memory,n());
 const keep=()=>{say('Обещаю поговорить позже');say('Продолжим разговор')};
 keep();assert.equal(n().relations.trust,5);assert.equal(h().positiveDays.size,1);
 keep();assert.equal(n().relations.trust,5);assert.equal(h().history.at(-1).outcome,'fulfilled_unrewarded');
 wait(1440);keep();assert.equal(n().relations.trust,10);
 wait(1440);keep();assert.equal(n().relations.trust,15);
 wait(1440);keep();assert.equal(n().relations.trust,20);assert.equal(n().relations.attachment,2);
 assert.equal(state.simulation.npcs[1].relations.trust??0,0);
 say('Обещаю поговорить позже');say('Не буду выполнять обещание');
 assert.equal(n().relations.trust,8);assert.equal(n().relations.attachment,0);assert.ok(h().grievance);
 const broken=h().grievance.id;assert.equal(h().history.at(-1).outcome,'broken');
 const beforeDuplicate=n().relations.trust;
 say('Не буду выполнять обещание');assert.equal(n().relations.trust,beforeDuplicate);
 state.memory.archive.push({summary:'архив',records:state.memory.recent.splice(0),}); // hidden records remain in separate canonical layer
 // The private archive may also hold hidden records in older/compacted snapshots.
 state.memory.archive.push({summary:'частный архив',records:state.memory.hidden_records.splice(0)});
 assert.equal(h().grievance.id,broken);
 assert.match(say('Ты мне доверяешь?'),/нарушенное обещание/);
 assert.doesNotMatch(say('Ты мне доверяешь?','n2'),/нарушенное обещание/);
 say('Прости за нарушенное обещание');assert.equal(n().relations.trust,8);assert.ok(h().apology);
 assert.match(say('Давай помиримся'),/пока не готов/);assert.ok(h().grievance);
 keep();assert.equal(n().relations.trust,8);assert.equal(h().repairDays.size,0);
 wait(1440);keep();assert.equal(h().repairDays.size,1);
 assert.match(say('Давай помиримся'),/пока не готов/);
 wait(1440);keep();assert.equal(h().repairDays.size,2);
 assert.match(say('Давай помиримся'),/оставим этот конфликт/);assert.equal(h().grievance,null);
 const after=n().relations.trust;
 say('Давай помиримся');assert.equal(n().relations.trust,after);
 const visible=publicMemory(state.memory);assert.ok(!records(visible).some(r=>r.kind==='emotion'));assert.deepEqual(visible.npc_memory,{});
 assert.ok(records(state.memory).filter(r=>r.kind==='emotion').every(r=>r.refs.every(id=>records(state.memory).some(x=>x.id===id))));
 assert.equal(JSON.stringify(simulateTurn(state,{kind:'menu'}).state),JSON.stringify(state));
 say('Давай встретимся здесь через пять минут');wait(11);assert.equal(n().relations.trust,after);assert.equal(h().grievance,null);
 assert.equal(JSON.stringify(s),original);
});

test('Emotional NPC Telegram path saves consequences and rollback; clean scenes avoid technical duplicate, private records never leave for AI',async()=>{
 const DB=d1(),log=[];let seq=1900;const calls=[];
 const AI={run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);calls.push(data);
  if(data.candidates)return {response:{candidate:data.candidates.find(c=>c.action===data.preferred)?.id??data.candidates[0].id}};
  return {response:{variants:[]}};
 }};
 const run=u=>onGameUpdate({DB,AI},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'e'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const row=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get(),snap=()=>JSON.parse(row().current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));await msg('/sandbox');await click(button('sandbox_ai_offer:'));await click(button('sandbox_ai_enter:'));
  const name=snap().state.simulation.npcs[0].name,say=text=>msg('Говорю '+name+': '+text),trust=()=>snap().state.simulation.npcs[0].relations.trust;
  await say('Обещаю поговорить позже');assert.match(last().text,/Буду помнить/);assert.doesNotMatch(last().text,/услышано обещание игрока|Произносит реплику/);
  await say('Продолжим разговор');assert.match(last().text,/Слово сдержано/);assert.doesNotMatch(last().text,/обещание продолжить разговор выполнено/);assert.equal(trust(),5);
  await say('Обещаю поговорить позже');const before=snap();
  await say('Не буду выполнять обещание');assert.equal(trust(),-7);assert.match(last().text,/нельзя рассчитывать/);
  await say('Ты мне доверяешь?');assert.match(last().text,/нарушенное обещание/);
  await say('Прости за нарушенное обещание');assert.equal(trust(),-7);
  assert.ok(records(snap().state.memory).some(r=>r.kind==='emotion'&&r.visibility==='hidden'));
  assert.doesNotMatch(JSON.stringify(calls),/REAL PROFILE|kind":"emotion"|feeling-broken|извинение услышано; конфликт|known_record_ids|mlw-dialogue:/i);
  // Restore the last turn, then verify the actual remembered state and unchanged profile.
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.equal(trust(),-7);
  assert.ok(!records(snap().state.memory).some(r=>r.kind==='emotion'&&r.id.endsWith('-apology')));
  assert.equal(before.state.simulation.npcs[0].relations.trust,5);assert.deepEqual(real(),original);
 }finally{DB.sql.close()}
});

test('Synthetic relationship lifecycle: earned friendship, adult mutual consent, initiative, boundaries, archive and no inferred player feelings',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {newSocial}=await import('./social.js');
 const {bondHistory}=await import('./player-bonds.js');
 const {sceneFacts}=await import('./narrative.js');
 const base=diagnosticFixture();base.story_id='synthetic-server-save';base.simulation.events=[];
 Object.assign(base.simulation.npcs[0],{name:'Мира',temperament:'outgoing',social:newSocial(32)});
 Object.assign(base.simulation.npcs[1],{name:'Тар',location:'a',temperament:'outgoing',social:newSocial(29)});
 const original=JSON.stringify(base);
 let s=base;
 const n=()=>s.simulation.npcs[0],h=()=>bondHistory(s.memory,n());
 function step(input,options={}){
  const r=simulateTurn(s,input,{npcVariant:0,...options});
  const line=sceneFacts(s,r).map(x=>x.text).join('\n');s=r.state;return line;
 }
 const say=(words,npc='n1',options={})=>step({kind:'talk',npc,words},options);
 const wait=(minutes=1440)=>step({kind:'wait',minutes});
 const keep=()=>{say('Обещаю поговорить позже');say('Продолжим разговор')};
 assert.match(say('Давай дружить'),/узнать тебя/);
 assert.match(say('Давай встречаться'),/пока не готов/);
 assert.match(say('Согласен на романтические отношения'),/нет действующего предложения/);
 keep();wait();keep();
 assert.match(say('Давай дружить'),/давай дружить/);assert.ok(h().friend);
 assert.match(say('Мы друзья?'),/считаю тебя другом/);
 assert.match(say('Мы друзья?','n2'),/пока знакомые/);
 assert.match(say('Давай встречаться'),/пока не готов/);
 for(let i=0;i<3;i++){wait();keep();}
 const ready=structuredClone(s);
 assert.ok(!h().partner&&!h().offer);
 const paused=simulateTurn(s,{kind:'pause'});assert.deepEqual(paused.state,s);
 const away=structuredClone(ready);away.simulation.npcs[0].location='b';
 assert.ok(!records(simulateTurn(away,{kind:'wait',minutes:1}).state.memory).some(r=>r.kind==='initiative'));
 const young=structuredClone(ready);young.simulation.npcs[0].social.age=17;
 const denied=simulateTurn(young,{kind:'talk',npc:'n1',words:'Давай встречаться'});
 assert.match(sceneFacts(young,denied).map(r=>r.text).join('\n'),/недоступны/);
 assert.ok(!bondHistory(denied.state.memory,denied.state.simulation.npcs[0]).partner);
 assert.match(wait(1),/Хочешь попробовать романтические отношения/);
 assert.ok(h().offer&&!h().partner);
 const proposed=structuredClone(s);
 assert.doesNotMatch(wait(1),/Хочешь попробовать/);
 assert.match(say('Согласен на романтические отношения'),/тоже этого хочу/);assert.ok(h().partner);
 assert.match(say('Как наши отношения?'),/договорились быть вместе/);
 const beforeEnd=structuredClone(s);
 say('Давай расстанемся','n1',{npcChoice:'observe'});
 assert.ok(h().closed&&!h().partner);
 assert.doesNotMatch(wait(1),/Хочешь попробовать/);
 assert.match(say('Давай встречаться'),/обозначил границу/);
 say('Готов обсуждать отношения');assert.ok(!h().closed&&!h().partner);
 s=proposed;wait();wait(1);assert.match(say('Согласна на романтические отношения'),/нет действующего предложения/);
 assert.ok(!h().partner);
 s=beforeEnd;
 s.memory.archive.push({summary:'hidden',records:s.memory.hidden_records.splice(0)});
 assert.ok(h().partner);assert.ok(!records(publicMemory(s.memory)).some(r=>r.kind==='bond'));
 for(let i=0;i<3;i++){say('Обещаю поговорить позже');say('Не буду выполнять обещание');}
 assert.match(wait(1),/не хочу продолжать романтические отношения/);assert.ok(h().npcClosed&&!h().partner);
 assert.match(say('Готов обсуждать отношения'),/не возобновлять/);
 assert.equal(JSON.stringify(base),original);
 const real=structuredClone(ready);real.story_id='real-story';
 assert.throws(()=>simulateTurn(real,{kind:'talk',npc:'n1',words:'Давай встречаться'}),/Invalid NPC personality/);
 for(const n of real.simulation.npcs)delete n.personality;
 const ignored=simulateTurn(real,{kind:'talk',npc:'n1',words:'Давай встречаться'});
 assert.equal(bondHistory(ignored.state.memory,ignored.state.simulation.npcs[0]).history.length,bondHistory(real.memory,real.simulation.npcs[0]).history.length);
});

test('Telegram relationship dialogue through AI test mode, multiday fatigue recovery, mutual consent and rollback in synthetic D1 only',async()=>{
 const {bondHistory}=await import('./player-bonds.js');
 const DB=d1(),log=[],calls=[];let seq=2400;
 const AI={run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);calls.push(data);
  if(data.candidates)return {response:{candidate:data.candidates.find(c=>c.action===data.preferred)?.id??data.candidates[0].id}};
  return {response:{variants:[]}};
 }};
 const run=u=>onGameUpdate({DB,AI},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'b'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const snap=()=>JSON.parse(DB.sql.prepare('SELECT current FROM mlw_sandbox_v1').get().current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));await msg('/sandbox');await click(button('sandbox_ai_offer:'));await click(button('sandbox_ai_enter:'));
  const name=snap().state.simulation.npcs[0].name,say=t=>msg('Говорю '+name+': '+t);
  const h=()=>{const s=snap().state;return bondHistory(s.memory,s.simulation.npcs[0])};
  const keep=async()=>{await say('Обещаю поговорить позже');assert.match(last().text,/Буду помнить/);await say('Продолжим разговор');assert.match(last().text,/Слово сдержано/)};
  await say('Давай встречаться');assert.match(last().text,/пока не готов/);
  await keep();await msg('Жду 24 часа');await keep();
  await say('Давай дружить');assert.ok(h().friend);assert.match(last().text,/давай дружить/);
  for(let i=0;i<3;i++){await msg('Жду 24 часа');await keep()}
  await msg('Жду 1 минуту');
  assert.match(last().text,/Хочешь попробовать романтические отношения/);assert.ok(h().offer&&!h().partner);
  const before=snap();
  await say('Согласен на романтические отношения');assert.ok(h().partner);assert.match(last().text,/тоже этого хочу/);
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.deepEqual(snap().state,before.state);assert.ok(h().offer&&!h().partner);
  await msg('/sandbox');await click(button('sandbox_text_enter:'));
  await say('Не хочу романтических отношений');assert.ok(h().closed&&!h().partner);
  await msg('Жду 1 минуту');assert.doesNotMatch(last().text,/Хочешь попробовать/);
  assert.doesNotMatch(JSON.stringify(calls),/REAL PROFILE|kind":"bond"|bond-proposal|known_record_ids|Подтверждено взаимное согласие/);
  assert.deepEqual(real(),original);
 }finally{DB.sql.close()}
});

test('Synthetic daily fatigue recovery is independent of time batching; real fixture retains original model',async()=>{
 const {advancePsychology,refreshGoal}=await import('./psychology.js');
 const n={id:'n1',goals:['work','rest'],psychology:{fatigue:900,socialNeed:0,stress:0,sociability:30,persistence:70,caution:30,goals:[{id:'work',mode:'work',base:800},{id:'rest',mode:'rest',base:0}],activeGoal:'rest'}};
 refreshGoal(n);const base={minute:0,npcs:[n]},one=structuredClone(base),split=structuredClone(base),original=structuredClone(base);
 advancePsychology(one,1440,{dailyRest:true});
 for(const t of [17,300,420,1000,1260,1300,1440]){advancePsychology(split,t,{dailyRest:true});split.minute=t;}
 assert.deepEqual(one.npcs,split.npcs);assert.ok(one.npcs[0].psychology.fatigue<700);
 advancePsychology(original,1440);assert.equal(original.npcs[0].psychology.fatigue,1000);
});

test('NPC personality: authored individual values, real professional practice, independent priorities, causal evolution and privacy',async()=>{
 const {simulateTurn}=await import('./simulation.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {personalityBias}=await import('./personality.js');
 const {sceneFacts}=await import('./narrative.js');
 const s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const original=JSON.stringify(s);let state=s;
 function step(input,options={}){
  const result=simulateTurn(state,input,{npcVariant:0,...options});
  const scene=sceneFacts(state,result).map(r=>r.text).join('\n');state=result.state;return scene;
 }
 const say=(words,id='n1')=>step({kind:'talk',npc:id,words});
 const npc=()=>state.simulation.npcs[0],exp=()=>npc().personality.experiences;
 assert.deepEqual(simulateTurn(s,{kind:'menu'}).state,s);
 assert.match(say('Что для тебя важно?'),/качество работы и верность слову/);
 assert.match(say('Что для тебя важно?','n2'),/знания и осторожность/);
 assert.equal(npc().personality.role,'artisan');
 assert.equal(state.simulation.npcs[1].personality.role,'scholar');
 assert.match(say('Какая у тебя цель?'),/устойчивый ритм/);
 assert.match(say('Какие у тебя привычки?'),/ремесла/);
 assert.equal(exp().practice.count,1);
 const day1=exp().practice.count;
 say('Я сделал много работы за тебя');assert.equal(exp().practice.count,day1);
 const keep=()=>{say('Обещаю поговорить позже');say('Продолжим разговор')};
 keep();keep();
 assert.equal(exp().kept.count,1);
 say('Обещаю поговорить позже');say('Не буду выполнять обещание');
 say('Обещаю поговорить позже');say('Не буду выполнять обещание');
 assert.equal(exp().breach.count,1);
 assert.equal(state.simulation.npcs[1].personality.experiences.breach.count,0);
 assert.ok(personalityBias(npc()).discipline>0);
 for(let i=0;i<2;i++)step({kind:'wait',minutes:1440});
 assert.equal(exp().practice.count,3);
 const after=exp().practice.count;
 assert.match(say('Какая у тебя цель?'),/закрепить мастерство/);
 assert.match(say('Как ты изменился?'),/собраннее/);
 assert.equal(exp().practice.count,after);
 const all=records(state.memory);
 assert.ok(all.some(r=>r.kind==='personality'&&r.text.includes('новый этап собственной цели')));
 for(const r of all.filter(r=>r.kind==='personality')){
  assert.equal(r.visibility,'hidden');assert.equal(r.refs.length,1);
  assert.ok(all.some(a=>a.id===r.refs[0]));
 }
 assert.ok(!records(publicMemory(state.memory)).some(r=>r.kind==='personality'));
 const archived=structuredClone(state);archived.memory.archive.push({summary:'archive',records:archived.memory.hidden_records.splice(0)});
 assert.deepEqual(simulateTurn(archived,{kind:'status'}).state,archived);
 const corrupted=structuredClone(state);corrupted.simulation.npcs[0].personality.experiences.practice.ref='no-such-event';
 assert.throws(()=>simulateTurn(corrupted,{kind:'menu'}),/Invalid personality experience/);
 const off=structuredClone(s);off.story_id='not-synthetic';
 const unchanged=simulateTurn(off,{kind:'wait',minutes:1440});
 assert.ok(unchanged.state.simulation.npcs.every(n=>!n.personality));
 assert.equal(JSON.stringify(s),original);
});

test('Personality habit can choose an actual rest action instead of work, with no false progress',async()=>{
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {refreshGoal}=await import('./psychology.js');
 const s=diagnosticFixture();s.story_id='synthetic-server-save';
 const w=s.simulation;w.events=[];w.minute=900;
 const n=w.npcs[0];Object.assign(n,{name:'Мастер',goals:['craft','rest'],psychology:{fatigue:750,socialNeed:0,stress:0,sociability:30,persistence:70,caution:30,goals:[{id:'craft',mode:'work',base:800},{id:'rest',mode:'rest',base:0}],activeGoal:'rest'}});
 refreshGoal(n);w.routines=[{id:'craft-time',kind:'activity',npc:'n1',location:'a',at:901,goal:'craft',activity:'занимается ремеслом'}];
 const r=simulateTurn(s,{kind:'wait',minutes:1});
 const after=r.state.simulation.npcs[0];
 assert.equal(after.activity,'делает перерыв и отдыхает');
 assert.equal(after.goalProgress.rest,1);assert.equal(after.personality.experiences.practice.count,0);
 assert.equal(after.psychology.fatigue,451);
 assert.ok(records(r.view.memory).some(x=>x.text.includes('делает перерыв')));
 const real=structuredClone(s);real.story_id='different-synthetic-fixture';
 const old=simulateTurn(real,{kind:'wait',minutes:1});
 assert.equal(old.state.simulation.npcs[0].activity,'занимается ремеслом');
});

test('Telegram personality dialogues and goals persist in D1; AI sees no private character counters and restore is exact',async()=>{
 const DB=d1(),log=[],calls=[];let seq=2900;
 const AI={run:async(_m,o)=>{
  const data=JSON.parse(o.messages[1].content);calls.push(data);
  if(data.candidates)return {response:{candidate:data.candidates.find(c=>c.action===data.preferred)?.id??data.candidates[0].id}};
  return {response:{variants:[]}};
 }};
 const run=u=>onGameUpdate({DB,AI},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'p'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const snap=()=>JSON.parse(DB.sql.prepare('SELECT current FROM mlw_sandbox_v1').get().current);
 const real=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['REAL PROFILE',...Array(7).fill(null)],memory:newMemory()})));
  const original=real();
  await msg('/sandbox');await click(button('sandbox_start:'));await msg('/sandbox');await click(button('sandbox_ai_offer:'));await click(button('sandbox_ai_enter:'));
  assert.ok(snap().state.simulation.npcs.every(n=>n.personality===undefined));
  const name=snap().state.simulation.npcs[0].name,say=t=>msg('Говорю '+name+': '+t);
  await say('Расскажи о себе');assert.match(last().text,/Я мастер/);
  await say('Какая у тебя цель?');assert.match(last().text,/устойчивый ритм/);
  await msg('Жду 24 часа');await msg('Жду 24 часа');
  assert.equal(snap().state.simulation.npcs[0].personality.experiences.practice.count,2);
  await msg('Жду 5 минут'); // third day's work occurs at 00:04, not at midnight
  assert.equal(snap().state.simulation.npcs[0].personality.experiences.practice.count,3);
  await say('Какая у тебя цель?');assert.match(last().text,/закрепить мастерство/);
  const before=snap();
  await msg('Жду 24 часа');
  assert.equal(snap().state.simulation.npcs[0].personality.experiences.practice.count,4);
  await msg('/sandbox');await click(button('sandbox_restore_offer:'));await click(button('sandbox_restore:'));
  assert.deepEqual(snap().state,before.state);
  assert.doesNotMatch(JSON.stringify(calls),/REAL PROFILE|kind":"personality"|experiences|known_record_ids|подтверждённая профессиональная практика/);
  assert.deepEqual(real(),original);
 }finally{DB.sql.close()}
});


test('Polished continuous scenes report weather transitions without repeating unchanged terrain',async()=>{
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const {simulateTurn}=await import('./simulation.js');
 const {sceneFacts}=await import('./narrative.js');
 const {renderContextScene}=await import('./story-render.js');
 const {storyPhraseOptions}=await import('./sandbox-ai.js');
 let s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 let context=null;
 const act=input=>{
  const result=simulateTurn(s,input),facts=sceneFacts(s,result);
  const rendered=renderContextScene(simulateTurn(s,{kind:'menu'}).view,[{before:s,result,facts,wording:facts.map(r=>storyPhraseOptions(r)[0]),input}],{context,sequence:false});
  s=result.state;context=rendered.context;return rendered.scene;
 };
 act({kind:'observe'});act({kind:'wait',minutes:358});
 const change=act({kind:'observe'});
 assert.match(change,/Погода изменилась: Дождь/);
 assert.doesNotMatch(change,/На равнине|Местность:/);
 assert.match(change,/Слышен шум дождя/);
 const next=act({kind:'observe'});assert.doesNotMatch(next,/Погода изменилась|Слышен шум дождя/);
});

test('Polished Telegram help and saved scene are read-only; NPC repeats use own public dialogue memory',async()=>{
 const DB=d1(),log=[];let seq=3500;
 const run=u=>onGameUpdate({DB},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const id=++seq;return run({update_id:id,callback_query:{id:'p'+id,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const row=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1').get(),snap=()=>JSON.parse(row().current);
 const profile=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1').get();
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['SYNTHETIC PROFILE SENTINEL',...Array(7).fill(null)],memory:newMemory()})));
  const original=profile();
  await msg('/sandbox');await click(button('sandbox_start:'));await msg('/sandbox');
  await click(button('sandbox_text_enter:'));assert.ok(last().text.length<700);
  const say=(words,n=0)=>msg('Говорю '+snap().state.simulation.npcs[n].name+': '+words);
  await say('Расскажи о себе');assert.match(last().text,/Я мастер/);assert.doesNotMatch(last().text,/обычным тоном|Произносит реплику/);
  await say('Расскажи о себе',1);assert.match(last().text,/сначала разобраться/);
  await say('Расскажи о себе');assert.match(last().text,/Ремесло — моё дело/);
  await say('Расскажи о себе');assert.match(last().text,/Я мастер/);
  const before=row();
  await msg('/sandbox');assert.doesNotMatch(last().text,/Последняя сохранённая сцена:|РЕЖИМЫ И БЕЗОПАСНОСТЬ/);
  const help=button('sandbox_help'),scene=button('sandbox_scene');
  await click(help);assert.match(last().text,/О личности NPC/);assert.match(last().text,/Workers AI/);
  assert.deepEqual(row(),before);
  await click(scene);assert.match(last().text,/Последняя сохранённая сцена:/);assert.ok(last().text.includes(snap().response));assert.deepEqual(row(),before);
  await say('Что для тебя важно?');assert.match(last().text,/качество работы и верность слову/);assert.equal(snap().state.simulation.turn,5);
  assert.deepEqual(profile(),original);
 }finally{DB.sql.close()}
});

test('Pre-release endurance: two synthetic Telegram sessions, 20 simulated days, mixed AI failures, archived dialogue, checkpoints and rollback',async()=>{
 const DB=d1(),log=new Map();let seq=7000,aiCalls=0,failed=0,malformed=0,privacyLeak=false;
 const env={DB,AI:{run:async(_model,o)=>{
  const data=JSON.parse(o.messages[1].content);++aiCalls;
  privacyLeak||=/PROFILE_SENTINEL|RAW_SENTINEL|telegram_id|known_record_ids|synthetic-server-save|consentAt/.test(JSON.stringify(data));
  if(aiCalls%3===0){failed++;throw Error('synthetic provider unavailable')}
  if(aiCalls%3===1){malformed++;return {response:'not valid json'}}
  if(data.candidates)return {response:{candidate:data.candidates.find(c=>c.action===data.preferred)?.id??data.candidates[0].id}};
  return {response:{variants:data.options.map(()=>0)}};
 }}};
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage'){
  assert.ok(b.text.length<=3800);
  for(const k of b.reply_markup?.inline_keyboard?.flat()??[])assert.ok(Buffer.byteLength(k.callback_data)<=64);
  log.set(b.chat_id,b);
 }});
 const update=(id,text)=>({update_id:++seq,message:{from:{id},chat:{id,type:'private'},text}});
 const msg=(id,text)=>run(update(id,text));
 const click=(id,data)=>{const i=++seq;return run({update_id:i,callback_query:{id:'endurance'+i,from:{id},message:{chat:{id,type:'private'}},data}})};
 const button=(id,p)=>log.get(id).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const rows=()=>DB.sql.prepare('SELECT * FROM mlw_sandbox_v1 ORDER BY test_id').all();
 const row=id=>rows().find(r=>r.test_id===id);
 const snap=id=>JSON.parse(row(id).current);
 const profiles=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
 const start=async id=>{await msg(id,'/sandbox');await click(id,button(id,'sandbox_start:'));await msg(id,'/sandbox');await click(id,button(id,'sandbox_ai_offer:'));await click(id,button(id,'sandbox_ai_enter:'))};
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  for(const id of [7101,7102]) DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run(String(id),JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['PROFILE_SENTINEL_'+id,...Array(7).fill(null)],memory:newMemory()})));
  const original=profiles();
  await start(7101);const a=rows()[0].test_id;
  await start(7102);const b=rows().find(r=>r.test_id!==a).test_id;
  const master=snap(a).state.simulation.npcs[0].name;
  const say=text=>msg(7101,'Говорю '+master+': '+text);
  await say('Обещаю поговорить позже');assert.match(log.get(7101).text,/Буду помнить/);
  const promiseRef=records(snap(a).state.memory).find(r=>r.id.endsWith('-agreement')).id;
  await msg(7102,'Осматриваюсь');const isolated=row(b);
  let maxSize=0;
  for(let day=0;day<20;day++){
   const pre=snap(a);
   await msg(7101,'Жду 24 часа');
   await msg(7101,'Осматриваюсь, затем жду пять минут');
   await say('Расскажи о себе');
   await say('Привет RAW_SENTINEL');
   const post=snap(a);assert.equal(post.state.simulation.turn,pre.state.simulation.turn+5);
   assert.equal(post.state.simulation.minute,pre.state.simulation.minute+1448);
   assert.equal(post.state.memory.significant_turns,post.state.simulation.turn);
   assert.doesNotMatch(log.get(7101).text,/RAW_SENTINEL|provider unavailable|not valid json|Литературный ИИ-черновик/);
   assert.deepEqual(row(b),isolated);
   maxSize=Math.max(maxSize,Buffer.byteLength(row(a).current));
  }
  const long=snap(a);
  assert.equal(long.state.simulation.turn,101);assert.ok(long.state.memory.archive.length>0);
  assert.ok(long.state.memory.checkpoints.length>=8);
  assert.ok(records(long.state.memory).some(r=>r.id===promiseRef));
  assert.ok(long.state.memory.archive.some(x=>x.records.some(r=>r.id.endsWith('-reply'))));
  await say('О чём мы договорились?');assert.match(log.get(7101).text,/обещание продолжить разговор/);
  await say('Продолжим разговор');assert.match(log.get(7101).text,/Слово сдержано/);
  const saved=row(a),before=snap(a);
  const replay=update(7101,'Осматриваюсь, затем жду пять минут');await run(replay);
  const after=row(a),calls=aiCalls;
  await run(replay);assert.deepEqual(row(a),after);assert.equal(aiCalls,calls);
  assert.equal(snap(a).state.simulation.turn,before.state.simulation.turn+2);
  await msg(7101,'/sandbox');await click(7101,button(7101,'sandbox_restore_offer:'));await click(7101,button(7101,'sandbox_restore:'));
  assert.deepEqual(snap(a).state,before.state);assert.deepEqual(snap(a).narration,before.narration);
  assert.ok(row(a).revision>saved.revision);assert.deepEqual(row(b),isolated);
  assert.deepEqual(profiles(),original);assert.ok(failed>0&&malformed>0);assert.equal(privacyLeak,false);
  console.log('Endurance metrics:',JSON.stringify({days:20,turnsBeforeRollback:105,aiCalls,failed,malformed,maxSnapshotBytes:maxSize,checkpoints:long.state.memory.checkpoints.length,archiveGroups:long.state.memory.archive.length}));
 }finally{DB.sql.close()}
});

test('Legacy inline snapshots cross 700 KB losslessly into atomic UTF-8 parts and recover across the boundary',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),store=serverSave(DB);
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const id='test-12345678-1234-1234-1234-123456789012';
 // An intentionally large synthetic archive, not a claim that this many
 // records came from real play. Size exactly below the legacy byte cap.
 const archive={summary:'Synthetic capacity fixture',records:[]};state.memory.archive.push(archive);
 const size=()=>Buffer.byteLength(JSON.stringify({format:'mlw-synthetic-server-v1',revision:0,request:-1,state,response:''}));
 for(let i=0;size()<695000;i++)archive.records.push({id:'capacity-'+i,version:1,game_time:'День 1 00:00',text:'Я😀'.repeat(500),status:'observed',visibility:'player',refs:[],kind:'world'});
 const remain=699700-size();assert.ok(remain>150);
 archive.records.push({id:'capacity-tail',version:1,game_time:'День 1 00:00',text:'x',status:'observed',visibility:'player',refs:[],kind:'world'});
 archive.records.at(-1).text+='x'.repeat(699700-size());
 assert.equal(size(),699700);
 try{
  await store.init();assert.equal(await store.create(id,state),true);
  const before=await store.read(id),raw=DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1').get();
  assert.equal(JSON.parse(raw.current).format,'mlw-synthetic-server-v1');
  const first=await store.commit(id,0,1,{kind:'observe'});assert.equal(first.status,'committed');
  const after=await serverSave(DB).read(id);
  assert.equal(after.state.simulation.turn,1);
  assert.deepEqual(after.state.memory.archive[0],before.state.memory.archive[0]);
  const head=DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1').get(),manifest=JSON.parse(head.current);
  assert.equal(head.previous,raw.current);assert.equal(manifest.format,'mlw-synthetic-parts-v1');assert.ok(manifest.bytes>700000);
  const parts=DB.sql.prepare('SELECT * FROM mlw_save_diagnostic_parts_v1 ORDER BY part').all();
  assert.equal(parts.length,manifest.count);
  assert.ok(parts.every(x=>Buffer.byteLength(x.data)<=256000));
  assert.equal(Buffer.byteLength(parts.map(x=>x.data).join('')),manifest.bytes);
  assert.equal((await store.commit(id,0,1,{kind:'observe'})).status,'duplicate');
  assert.equal((await store.recover(id,{revision:1,request:2,confirmed:true})).status,'restored');
  assert.deepEqual((await store.read(id)).state,before.state);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostic_parts_v1').get().n,0);
  assert.equal((await store.commit(id,2,3,{kind:'observe'})).status,'committed');
  assert.equal((await store.inspect(id)).readable,true);
  await store.remove(id);assert.equal(DB.sql.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostic_parts_v1').get().n,0);
 }finally{DB.sql.close()}
});


test('Chunked synthetic save: multi-megabyte state, failed batch, lost acknowledgement, concurrent commit, corruption and cleanup',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),store=serverSave(DB),id='test-'+crypto.randomUUID(),other='test-'+crypto.randomUUID();
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const entries=Array.from({length:520},(_,i)=>({id:'synthetic-large-'+i,version:1,game_time:'День 1 00:00',text:'Данные 🧪 '.repeat(300),status:'observed',visibility:'player',refs:i?['synthetic-large-'+(i-1)]:[],kind:'world'}));
 state.memory.archive.push({summary:'Synthetic stress archive',records:entries});
 const head=()=>DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1 WHERE test_id=?').get(id);
 const parts=()=>DB.sql.prepare('SELECT * FROM mlw_save_diagnostic_parts_v1 WHERE test_id=? ORDER BY snapshot_id,part').all(id);
 try{
  await store.init();assert.ok(await store.create(id,state));assert.ok(await store.create(other,state));
  const base=await store.read(id),foreign=await store.read(other);
  assert.deepEqual(base.state,state);assert.ok(JSON.parse(head().current).bytes>2_000_000);
  const raw=head(),oldParts=parts();
  // Inject an SQL failure after the head update, within the same actual
  // SQLite transaction; then prove the head and every part rolled back.
  const failure={prepare:DB.prepare.bind(DB),batch:stmts=>DB.batch([...stmts.slice(0,2),DB.prepare('INSERT INTO deliberately_missing_table VALUES (1)'),...stmts.slice(2)])};
  await assert.rejects(()=>serverSave(failure).commit(id,0,10,{kind:'observe'}));
  assert.deepEqual(head(),raw);assert.deepEqual(parts(),oldParts);
  const lost={prepare:DB.prepare.bind(DB),async batch(stmts){await DB.batch(stmts);throw Error('synthetic lost acknowledgement')}};
  await assert.rejects(()=>serverSave(lost).commit(id,0,10,{kind:'observe'}),/lost acknowledgement/);
  const saved=await store.read(id);assert.equal(saved.state.simulation.turn,1);
  assert.equal((await store.commit(id,0,10,{kind:'wait',minutes:5})).status,'duplicate');
  assert.deepEqual((await store.read(id)).state.memory.archive[0],base.state.memory.archive[0]);
  const race=await Promise.all([store.commit(id,1,11,{kind:'wait',minutes:1}),store.commit(id,1,12,{kind:'wait',minutes:2})]);
  assert.equal(race.filter(x=>x.status==='committed').length,1);
  const h=head(),current=JSON.parse(h.current),previous=JSON.parse(h.previous);
  assert.deepEqual(new Set(parts().map(p=>p.snapshot_id)),new Set([current.snapshot,previous.snapshot]));
  // Corrupt a part of current without altering the previous snapshot.
  DB.sql.prepare('UPDATE mlw_save_diagnostic_parts_v1 SET data=? WHERE test_id=? AND snapshot_id=? AND part=0').run('corrupted',id,current.snapshot);
  assert.equal((await store.inspect(id)).readable,false);assert.equal((await store.inspect(id)).backup,true);
  assert.equal((await store.recover(id,{revision:2,request:13,confirmed:true})).status,'restored');
  assert.deepEqual((await store.read(id)).state,saved.state);
  assert.deepEqual(await store.read(other),foreign);
  const before=parts();
  // An expired disposable test is removed along with its parts, without
  // touching the other synthetic session.
  DB.sql.prepare('UPDATE mlw_save_diagnostics_v1 SET touched=0 WHERE test_id=?').run(id);
  await store.cleanup();assert.equal(parts().length,0);assert.ok(before.length>0);assert.deepEqual(await store.read(other),foreign);
  await store.remove(other);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_parts_v1').get().n,0);
 }finally{DB.sql.close()}
});

test('Telegram chunked sandbox: read, text-mode commit, guarded erasure and profile deletion preserve other synthetic user',async()=>{
 const {serverSave,SANDBOX_PARTS}=await import('./server-save.js');
 const {deleteSandboxAndPlayer}=await import('./sandbox.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),log=[];let seq=8100;
 const env={DB,AI:{run:async()=>{throw Error('No provider expected')}}};
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=(id,text)=>run({update_id:++seq,message:{from:{id},chat:{id,type:'private'},text}});
 const click=(id,data)=>{const i=++seq;return run({update_id:i,callback_query:{id:'chunk'+i,from:{id},message:{chat:{id,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p)).callback_data;
 const parts=id=>DB.sql.prepare('SELECT COUNT(*) n FROM '+SANDBOX_PARTS+' WHERE test_id=?').get(id).n;
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 state.memory.archive.push({summary:'Synthetic large Telegram archive',records:Array.from({length:260},(_,i)=>({id:'test-event-'+i,version:1,game_time:'День 1 00:00',text:'событие🧪'.repeat(240),status:'observed',visibility:'player',refs:[],kind:'world'}))});
 const sid=async(id,session)=>{const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sandbox-v1:'+id+':'+session))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);return 'test-'+[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')};
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  const session='a1234567890b',ids=['8101','8102'];
  for(const id of ids)DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run(id,JSON.stringify(player({session,sourceConsent:false,confirmed:false,profile:['SYNTHETIC_SENTINEL_'+id,...Array(7).fill(null)],memory:newMemory()})));
  const [a,b]=await Promise.all(ids.map(id=>sid(id,session))),[sa,sb]=ids.map(id=>serverSave(DB,{owner:{id,session}}));
  await sa.init();await sa.create(a,state,1);await sb.create(b,state,1);
  const foreign=await sb.read(b),foreignParts=parts(b),profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
  assert.ok(parts(a)>0&&foreignParts>0);
  await msg(8101,'/sandbox');assert.match(last().text,/Ход: 0/);
  await click(8101,button('sandbox_text_enter:'));await msg(8101,'Осматриваюсь, затем жду пять минут');
  assert.match(last().text,/Тестовый ход сохранён/);
  const saved=await sa.read(a);assert.equal(saved.state.simulation.turn,2);assert.deepEqual(saved.state.memory.archive[0],state.memory.archive[0]);
  await msg(8101,'/sandbox');await click(8101,button('sandbox_restore_offer:'));await click(8101,button('sandbox_restore:'));
  assert.deepEqual((await sa.read(a)).state,state);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all(),profiles);
  const before=parts(a);assert.equal((await deleteSandboxAndPlayer(DB,'8101',session,0)).meta.changes,0);assert.equal(parts(a),before);
  await msg(8101,'/sandbox');await click(8101,button('sandbox_erase_offer:'));await click(8101,button('sandbox_erase:'));assert.equal(parts(a),0);
  assert.equal((await sa.inspect(a)).deleted,true);
  assert.ok(await sa.create(a,state,++seq));assert.ok(parts(a)>0);
  assert.equal((await deleteSandboxAndPlayer(DB,'8101',session,1)).meta.changes,1);
  assert.equal(parts(a),0);assert.equal(await sa.inspect(a),null);
  assert.deepEqual(await sb.read(b),foreign);assert.equal(parts(b),foreignParts);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),[profiles[1]]);
 }finally{DB.sql.close()}
});

test('Dedicated Telegram large-save diagnostic never accesses real or existing sandbox state and removes all temporary parts',async()=>{
 const DB=d1(),log=[];let seq=9000;
 const run=u=>onGameUpdate({DB,MLW_ADMIN_CHAT_ID:"42"},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const i=++seq;return run({update_id:i,callback_query:{id:'large'+i,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run('42',JSON.stringify(player({sourceConsent:false,confirmed:false,profile:['SYNTHETIC PROFILE SENTINEL',...Array(7).fill(null)],memory:newMemory()})));
  const profile=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_large_saves'));
  assert.match(last().text,/ПРОВЕРКА БОЛЬШИХ СОХРАНЕНИЙ/);assert.equal((last().text.match(/✅/g)||[]).length,6);
  assert.doesNotMatch(last().text,/❌|SYNTHETIC PROFILE SENTINEL/);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostics_v1').get().n,0);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_parts_v1').get().n,0);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profile);
 }finally{DB.sql.close()}
});

test('Synthetic safety ceiling rejects a new turn without dropping any saved event',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),store=serverSave(DB),id='test-'+crypto.randomUUID();
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const archive={records:state.memory.facts}; // Non-archivable working facts still have a safety ceiling.
 const size=()=>Buffer.byteLength(JSON.stringify({format:'mlw-synthetic-server-v1',revision:0,request:-1,state,response:''}));
 const target=8*1024*1024-4096-150;
 const make=(i,text)=>({id:'synthetic-ceiling-'+i,version:1,game_time:'День 1 00:00',text,status:'observed',visibility:'player',refs:[],kind:'world'});
 let bytes=size(),i=0;
 while(true){
  const rec=make(i,'x'.repeat(3900)),n=Buffer.byteLength(JSON.stringify(rec))+(i?1:0);
  if(bytes+n>target-200)break;
  archive.records.push(rec);bytes+=n;i++;
 }
 archive.records.push(make(i,'x'));
 archive.records.at(-1).text+='x'.repeat(target-size());
 assert.equal(size(),target);
 try{
  await store.init();assert.equal(await store.create(id,state),true);
  const snapshot=await store.read(id),head=DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1').get();
  const parts=()=>DB.sql.prepare('SELECT * FROM mlw_save_diagnostic_parts_v1 ORDER BY part').all();
  const before=parts();
  assert.equal((await store.commit(id,0,1,{kind:'observe'})).status,'capacity');
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1').get(),head);
  assert.deepEqual(parts(),before);assert.deepEqual(await store.read(id),snapshot);
  await store.remove(id);assert.equal(parts().length,0);
 }finally{DB.sql.close()}
});

test('Independent archive migrates legacy data, appends only new pages, preserves exact rollback and rejects damaged branches',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),legacy=serverSave(DB,{archiveThreshold:Infinity}),store=serverSave(DB),id='test-'+crypto.randomUUID(),other='test-'+crypto.randomUUID();
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const entry=(i,text='Журнал 🧪 '.repeat(240))=>({id:'archive-test-'+i,version:1,game_time:'День 1 00:00',text,status:'observed',visibility:'player',refs:i?['archive-test-'+(i-1)]:[],kind:'world'});
 state.memory.archive=[{summary:'Artificial Unicode history',records:Array.from({length:1000},(_,i)=>entry(i))}];
 state.memory.recent=Array.from({length:24},(_,i)=>entry(1000+i,'synthetic recent '+i));
 const pages=()=>DB.sql.prepare('SELECT hash,prev,start,data FROM mlw_save_diagnostic_archive_v1 WHERE test_id=? ORDER BY hash').all(id);
 const head=()=>DB.sql.prepare('SELECT * FROM mlw_save_diagnostics_v1 WHERE test_id=?').get(id);
 try{
  await legacy.init();assert.equal(await legacy.create(id,state),true);assert.equal(pages().length,0);
  const raw=head();assert.equal(JSON.parse(raw.current).format,'mlw-synthetic-parts-v1');
  assert.equal(await legacy.create(other,state),true);const isolated=await legacy.read(other);
  const failed={prepare:DB.prepare.bind(DB),batch:stmts=>DB.batch([...stmts.slice(0,3),DB.prepare('INSERT INTO missing_archive_test VALUES (0)'),...stmts.slice(3)])};
  await assert.rejects(()=>serverSave(failed).commit(id,0,1,{kind:'observe'}));assert.deepEqual(head(),raw);assert.equal(pages().length,0);
  assert.equal((await store.commit(id,0,1,{kind:'observe'})).status,'committed');
  const a=await store.read(id),firstRef=JSON.parse(head().current).archive,firstPages=pages();
  assert.ok(firstRef.bytes>4*1024*1024);assert.ok(firstPages.length>8);assert.deepEqual(a.state.memory.archive[0],state.memory.archive[0]);
  assert.equal((await store.commit(id,1,2,{kind:'observe'})).status,'committed');
  const b=await store.read(id),secondRef=JSON.parse(head().current).archive,secondPages=pages();
  assert.ok(secondRef.pages>firstRef.pages);assert.ok(secondRef.pages-firstRef.pages<=2);
  assert.deepEqual(secondPages.filter(x=>firstPages.some(p=>p.hash===x.hash)),firstPages);
  assert.equal((await store.commit(id,1,2,{kind:'wait',minutes:4})).status,'duplicate');assert.deepEqual(pages(),secondPages);
  // The newest page belongs only to the current root; the previous root is independent.
  DB.sql.prepare('UPDATE mlw_save_diagnostic_archive_v1 SET data=? WHERE test_id=? AND hash=?').run('malformed',id,secondRef.root);
  assert.equal((await store.inspect(id)).readable,false);assert.equal((await store.inspect(id)).backup,true);
  assert.equal((await store.recover(id,{revision:2,request:3,confirmed:true})).status,'restored');assert.deepEqual((await store.read(id)).state,a.state);
  // Retry the same branch: its content-addressed page is repaired from the
  // trusted new event, not copied from damaged storage.
  assert.equal((await store.commit(id,3,4,{kind:'observe'})).status,'committed');
  assert.equal(JSON.parse(head().current).archive.root,secondRef.root);
  assert.deepEqual((await store.read(id)).state.memory.archive,b.state.memory.archive);
  const race=await Promise.all([store.commit(id,4,5,{kind:'observe'}),store.commit(id,4,6,{kind:'wait',minutes:2})]);
  assert.equal(race.filter(r=>r.status==='committed').length,1);
  const r=await store.read(id);assert.equal(r.state.simulation.turn,3);
  const lost={prepare:DB.prepare.bind(DB),async batch(stmts){await DB.batch(stmts);throw Error('synthetic lost acknowledgement')}};
  await assert.rejects(()=>serverSave(lost).commit(id,5,7,{kind:'observe'}),/lost acknowledgement/);
  const saved=await store.read(id);assert.equal(saved.state.simulation.turn,4);
  const savedPages=pages();
  assert.equal((await store.commit(id,5,7,{kind:'observe'})).status,'duplicate');
  assert.deepEqual(pages(),savedPages);
  assert.deepEqual(await legacy.read(other),isolated);
  await store.remove(id);assert.equal(pages().length,0);
  await legacy.remove(other);assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_archive_v1').get().n,0);
 }finally{DB.sql.close()}
});

test('More than 8 MiB of synthetic archive survives independent core save and continued action',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),store=serverSave(DB),id='test-'+crypto.randomUUID();
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 state.memory.archive=[{summary:'Synthetic 9 MB history',records:Array.from({length:2300},(_,i)=>({id:'big-event-'+i,version:1,game_time:'День 1 00:00',text:'Я😀'.repeat(640),status:'observed',visibility:'player',refs:i?['big-event-'+(i-1)]:[],kind:'world'}))}];
 try{
  await store.init();assert.equal(await store.create(id,state),true);
  const head=()=>JSON.parse(DB.sql.prepare('SELECT current FROM mlw_save_diagnostics_v1').get().current);
  const before=head();assert.ok(before.archive.bytes>8*1024*1024);assert.equal(before.state.memory.archive.length,0);
  assert.deepEqual((await store.read(id)).state,state);
  assert.equal((await store.commit(id,0,10,{kind:'observe'})).status,'committed');
  assert.equal(head().archive.root,before.archive.root);
  const saved=await store.read(id);assert.equal(saved.state.simulation.turn,1);assert.deepEqual(saved.state.memory.archive,state.memory.archive);
  await store.remove(id);assert.equal(DB.sql.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostic_archive_v1').get().n,0);
  console.log('Independent archive bytes:',before.archive.bytes,'pages:',before.archive.pages);
 }finally{DB.sql.close()}
});

test('Telegram independent archive diagnostic is disposable and guarded sandbox deletion removes only its own archive',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {SANDBOX_ARCHIVE}=await import('./archive-store.js');
 const {deleteSandboxAndPlayer}=await import('./sandbox.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),log=[];let seq=9500;
 const run=u=>onGameUpdate({DB,MLW_ADMIN_CHAT_ID:"42"},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>{const i=++seq;return run({update_id:i,callback_query:{id:'arc'+i,from:{id:42},message:{chat:{id:42,type:'private'}},data}})};
 const last=()=>log.at(-1),button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 state.memory.archive=[{summary:'Artificial record',records:[{id:'old-event',version:1,game_time:'День 1 00:00',text:'Synthetic artifact',status:'observed',visibility:'player',refs:[],kind:'world'}]}];
 const session='a1234567890b',ids=['42','43'];
 const sid=async id=>{const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sandbox-v1:'+id+':'+session))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);return 'test-'+[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')};
 try{
  await DB.prepare('CREATE TABLE mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)').run();
  for(const id of ids)DB.sql.prepare('INSERT INTO mlw_players_v1 VALUES (?,1,?)').run(id,JSON.stringify(player({session,sourceConsent:false,confirmed:false,profile:['SYNTHETIC SENTINEL '+id,...Array(7).fill(null)],memory:newMemory()})));
  const [a,b]=await Promise.all(ids.map(sid)),[sa,sb]=ids.map(id=>serverSave(DB,{owner:{id,session},archiveThreshold:1}));
  await sa.init();assert.ok(await sa.create(a,state,1));assert.ok(await sb.create(b,state,1));
  const rows=()=>DB.sql.prepare('SELECT * FROM '+SANDBOX_ARCHIVE+' ORDER BY test_id,hash').all();
  const orig=rows(),profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
  const foreign=await sb.read(b);
  await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_archive'));
  assert.match(last().text,/ПРОВЕРКА НЕЗАВИСИМОГО АРХИВА/);assert.equal((last().text.match(/✅/g)||[]).length,6);assert.doesNotMatch(last().text,/❌|SYNTHETIC SENTINEL/);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_archive_v1').get().n,0);
  assert.deepEqual(rows(),orig);assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all(),profiles);
  assert.equal((await deleteSandboxAndPlayer(DB,'42',session,0)).meta.changes,0);assert.deepEqual(rows(),orig);
  assert.equal(await sa.erase(a,0,++seq),true);assert.equal(rows().filter(r=>r.test_id===a).length,0);
  assert.equal(await sa.create(a,state,++seq),true);assert.equal((await deleteSandboxAndPlayer(DB,'42',session,1)).meta.changes,1);
  assert.deepEqual(rows(),orig.filter(r=>r.test_id===b));assert.deepEqual(await sb.read(b),foreign);
 }finally{DB.sql.close()}
});

test('An older archived NPC exchange can fill the relevant context slot without leaking another NPC or raw speech',async()=>{
 const {diagnosticFixture}=await import('./simulation.js');
 const {dialogueContext}=await import('./immersion.js');
 const {dialogueCandidates}=await import('./sandbox-ai.js');
 const base=diagnosticFixture(),npc=base.simulation.npcs[0],m=base.memory;
 const pair=(i,words,line,visibility='player')=>[
  {id:'turn-'+i+'-words',version:1,game_time:'День 1 00:00',text:'Слова игрока: '+words,status:'observed',visibility,refs:[],kind:'dialogue'},
  {id:'turn-'+i+'-reply',version:1,game_time:'День 1 00:00',text:npc.name+': слушает обращение.\n— '+line,status:'observed',visibility,refs:['turn-'+i+'-words'],kind:'dialogue'}
 ];
 const old=pair(1,'Привет SECRET_RAW','Привет.'),recent=[...pair(3,'Спасибо','Спасибо.'),...pair(4,'До встречи','До встречи.'),...pair(5,'Вопрос?','Слушаю.')],foreign=pair(2,'Привет FOREIGN_RAW','FOREIGN_REPLY'),hidden=pair(6,'Привет PRIVATE_RAW','PRIVATE_REPLY','hidden');
 m.archive=[{summary:'synthetic old exchange',records:[...old,...foreign]}];m.recent=recent;m.hidden_records=hidden;
 m.npc_memory[npc.id]={known_record_ids:[...old,...recent,...hidden].map(x=>x.id),last_interaction:null,obligations:[]};
 assert.deepEqual(dialogueContext(base,npc).history.map(x=>x.turn),[5,4,3]);
 assert.deepEqual(dialogueContext(base,npc,'greeting').history.map(x=>x.turn),[5,4,1]);
 const context=dialogueCandidates(base,npc,{options:['respond'],preferred:'respond'},'greeting').context;
 assert.equal(context.recent.length,3);assert.equal(context.recent[2].intent,'greeting');
 assert.doesNotMatch(JSON.stringify(context),/SECRET_RAW|FOREIGN|PRIVATE/);
});

test('Telegram selective memory diagnostic reads fewer bodies, verifies versions, NPC privacy and rollback without touching profiles',async()=>{
 const {selectiveMemoryDiagnostics}=await import('./server-save-diagnostics.js');
 const DB=d1(),log=[];let seq=12000;
 const run=u=>onGameUpdate({DB,MLW_ADMIN_CHAT_ID:"42"},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'sel'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  const result=await selectiveMemoryDiagnostics(DB);
  assert.ok(Object.values(result.checks).every(Boolean),JSON.stringify(result));assert.ok(result.loadedPages<result.totalPages);
  console.log('Selective lookup metrics:',JSON.stringify(result));
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_selective'));
  assert.match(log.at(-1).text,/ПРОВЕРКА ВЫБОРОЧНОЙ ПАМЯТИ/);assert.equal((log.at(-1).text.match(/✅/g)||[]).length,7);assert.doesNotMatch(log.at(-1).text,/❌/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
  assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_archive_v1').get().n,0);
 }finally{DB.sql.close()}
});

test('Selective index supports legacy prefix, exact byte offsets, cross-page records, corruption and proof of active branch',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {compileWorld,generateWorld}=await import('./worlds.js');
 const DB=d1(),store=serverSave(DB,{archiveThreshold:1}),id='test-'+crypto.randomUUID(),other='test-'+crypto.randomUUID(),table='mlw_save_diagnostic_archive_v1';
 const state={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))};
 const entry=(i,text='Я😀'.repeat(640))=>({id:'indexed-'+i,version:1,game_time:'День 1 00:00',text,status:'observed',visibility:'player',refs:[],kind:'world'});
 state.memory.archive=[{summary:'Synthetic Unicode',records:Array.from({length:500},(_,i)=>entry(i))}];
 state.memory.recent=Array.from({length:24},(_,i)=>entry(500+i,'Recent'));
 const head=()=>JSON.parse(DB.sql.prepare('SELECT current FROM mlw_save_diagnostics_v1 WHERE test_id=?').get(id).current);
 const query=(key,version)=>[{id:key,...(version?{version}:{})}];
 const checksum=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id+'\n'+raw))),v=>v.toString(16).padStart(2,'0')).join('');
 try{
  await store.init();assert.ok(await store.create(id,state));assert.ok(await store.create(other,state));
  const original=head(),catalog=JSON.parse(DB.sql.prepare('SELECT data FROM '+table+' WHERE test_id=? AND hash=?').get(id,original.archive.index.root).data);
  const crossing=catalog.entries.find(e=>{let n=0;return catalog.pages.some(p=>{n+=p[1];return e[3]<n&&e[3]+e[4]>n})});
  assert.ok(crossing);
  const selected=await store.selectMemory(id,query(crossing[0]));
  assert.deepEqual(selected.records[0],state.memory.archive[0].records.find(r=>r.id===crossing[0]));assert.equal(selected.stats.dataPages,2);
  // A damaged unrequested body can be skipped but is still caught by full read.
  const skipped=catalog.pages.at(-1)[0],body=DB.sql.prepare('SELECT data FROM '+table+' WHERE test_id=? AND hash=?').get(id,skipped).data;
  DB.sql.prepare('UPDATE '+table+' SET data=? WHERE test_id=? AND hash=?').run('x',id,skipped);
  assert.deepEqual((await store.selectMemory(id,query('indexed-0'))).records,[state.memory.archive[0].records[0]]);
  await assert.rejects(()=>store.selectMemory(id,query('indexed-499')));
  await assert.rejects(()=>store.read(id));
  assert.deepEqual((await store.selectMemory(other,query('indexed-499'))).records,[state.memory.archive[0].records.at(-1)]);
  DB.sql.prepare('UPDATE '+table+' SET data=? WHERE test_id=? AND hash=?').run(body,id,skipped);
  // Emulate pre-index v1 exactly (same canonical event pages, four-field ref).
  delete original.archive.index;
  const raw=JSON.stringify(original);DB.sql.prepare('UPDATE mlw_save_diagnostics_v1 SET current=?,checksum=? WHERE test_id=?').run(raw,await checksum(raw),id);
  DB.sql.prepare('DELETE FROM '+table+' WHERE test_id=? AND start IN (2,3)').run(id);
  const legacy=await store.selectMemory(id,query('indexed-0'));assert.equal(legacy.stats.legacyPages,original.archive.pages);assert.equal(legacy.stats.indexPages,0);
  assert.equal((await store.commit(id,0,10,{kind:'observe'})).status,'committed');
  const newer=head();assert.deepEqual(newer.archive.index.base,original.archive);
  const mixed=await store.selectMemory(id,[{id:'indexed-0'},{id:'indexed-500'}]);
  assert.deepEqual(mixed.records,[state.memory.archive[0].records[0],state.memory.recent[0]]);assert.ok(mixed.stats.indexPages>0);
  assert.equal((await store.recover(id,{revision:1,request:11,confirmed:true})).status,'restored');
  assert.equal(head().archive.index,undefined);
  const rewind=await store.selectMemory(id,query('indexed-0'));assert.equal(rewind.stats.indexPages,0);assert.deepEqual(rewind.records,legacy.records);
  assert.equal((await store.selectMemory(id,query('does-not-exist'))).records[0],null);
  await assert.rejects(()=>store.selectMemory(id,Array.from({length:17},()=>({id:'indexed-0'}))));
  await store.remove(id);await store.remove(other);assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 }finally{DB.sql.close()}
});

test('Selective game commits preserve canonical state, archived NPC promise and full-read equivalence',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {diagnosticFixture,simulateTurn}=await import('./simulation.js');
 const {openCommitments}=await import('./conversation.js');
 const {dialogueContext}=await import('./immersion.js');
 const DB=d1(),fast=serverSave(DB,{archiveThreshold:1}),slow=serverSave(DB,{archiveThreshold:1,selectiveTurns:false}),a='test-'+crypto.randomUUID(),b='test-'+crypto.randomUUID();
 const base=diagnosticFixture();base.story_id='synthetic-server-save';base.simulation.events=[];
 Object.assign(base.simulation.npcs[0],{name:'Мира',temperament:'outgoing'});
 const s=simulateTurn(base,{kind:'talk',npc:'n1',words:'Обещаю поговорить позже'},{npcVariant:0}).state;
 const old=s.memory.recent.splice(0);
 const filler=Array.from({length:400},(_,i)=>({id:'fixture-'+i,version:1,game_time:'День 1 00:00',text:'Искусственная запись 🧪 '.repeat(100),status:'observed',visibility:'player',refs:[],kind:'world'}));
 s.memory.archive.push({summary:'Old NPC exchange',records:old},{summary:'Synthetic unrelated archive',records:filler});
 const normalized=x=>{const c=structuredClone(x);for(const cp of c.memory.checkpoints??[])delete cp.id;return c};
 try{
  await fast.init();assert.ok(await fast.create(a,s));assert.ok(await slow.create(b,s));
  assert.equal(openCommitments(s.memory,s.simulation.npcs[0]).length,1);
  let selected=0;
  const steps=[{kind:'talk',npc:'n1',words:'О чём мы договорились?'},{kind:'talk',npc:'n1',words:'Продолжим разговор'},{kind:'observe'},{kind:'wait',minutes:5},{kind:'talk',npc:'n1',words:'Ты мне доверяешь?'}];
  for(let i=0;i<steps.length;i++){
   const x=await fast.commit(a,i,10+i,steps[i]),y=await slow.commit(b,i,10+i,steps[i]);
   assert.equal(x.status,'committed');assert.equal(y.status,'committed');assert.equal(x.response,y.response);
   if(x.projection){assert.ok(x.projection.dataPages<x.projection.totalPages);selected++}
   const [u,v]=await Promise.all([fast.read(a),slow.read(b)]);
   assert.deepEqual(normalized(u.state),normalized(v.state));
   assert.deepEqual(dialogueContext(u.state,u.state.simulation.npcs[0]),dialogueContext(v.state,v.state.simulation.npcs[0]));
   if(i===0)assert.equal(openCommitments(u.state.memory,u.state.simulation.npcs[0]).length,1);
   if(i===1)assert.equal(openCommitments(u.state.memory,u.state.simulation.npcs[0]).length,0);
  }
  assert.ok(selected>=4);
  await fast.remove(a);await slow.remove(b);
 }finally{DB.sql.close()}
});

test('Telegram disaster diagnostic verifies selective real commits, independent restoration and isolated cleanup',async()=>{
 const {resilienceDiagnostics}=await import('./server-save-diagnostics.js');
 const DB=d1(),log=[];let seq=13000;
 const run=u=>onGameUpdate({DB,MLW_ADMIN_CHAT_ID:"42"},u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'res'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  const result=await resilienceDiagnostics(DB);console.log('Disaster diagnostic:',JSON.stringify(result));
  assert.ok(Object.values(result.checks).every(Boolean),JSON.stringify(result));
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_resilience'));
  assert.match(log.at(-1).text,/ПРОВЕРКА АВАРИЙНОГО ВОССТАНОВЛЕНИЯ/);assert.equal((log.at(-1).text.match(/✅/g)||[]).length,8);assert.doesNotMatch(log.at(-1).text,/❌/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
  for(const t of ['mlw_save_diagnostics_v1','mlw_save_diagnostic_archive_v1','mlw_save_diagnostic_disaster_v1','mlw_save_diagnostic_disaster_archive_v1','mlw_save_diagnostic_disaster_parts_v1'])assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM '+t).get().n,0);
 }finally{DB.sql.close()}
});

test('Independent chunked backup rejects tampering, then exactly restores the last accepted state',async()=>{
 const {serverSave}=await import('./server-save.js');
 const {diagnosticFixture}=await import('./simulation.js');
 const DB=d1(),store=serverSave(DB),id='test-'+crypto.randomUUID();
 const s=diagnosticFixture();s.story_id='synthetic-server-save';
 s.memory.archive.push({summary:'Synthetic large core',records:Array.from({length:260},(_,i)=>({id:'large-backup-'+i,version:1,game_time:'День 1 00:00',text:'Запись 🧪 '.repeat(300),status:'observed',visibility:'player',refs:[],kind:'world'}))});
 const main='mlw_save_diagnostics_v1',parts='mlw_save_diagnostic_parts_v1',backup='mlw_save_diagnostic_disaster_v1',bp='mlw_save_diagnostic_disaster_parts_v1';
 const row=t=>DB.sql.prepare('SELECT * FROM '+t+' WHERE test_id=?').get(id);
 try{
  await store.init();assert.ok(await store.create(id,s));
  assert.equal((await store.commit(id,0,10,{kind:'observe'})).status,'committed');
  const saved=await store.read(id),head=row(main),mirror=row(backup);
  assert.equal(mirror.revision,head.revision);assert.equal(mirror.checksum,head.checksum);
  const manifest=JSON.parse(mirror.current);assert.ok(manifest.count>1);
  const chunk=DB.sql.prepare('SELECT data FROM '+bp+' WHERE test_id=? AND snapshot_id=? AND part=0').get(id,manifest.snapshot);
  DB.sql.prepare('DELETE FROM '+parts+' WHERE test_id=?').run(id);
  DB.sql.prepare('UPDATE '+bp+' SET data=? WHERE test_id=? AND snapshot_id=? AND part=0').run('damaged',id,manifest.snapshot);
  assert.equal((await store.inspect(id)).disaster,false);
  await assert.rejects(()=>store.recoverDisaster(id,{revision:1,request:11,confirmed:true}));
  assert.deepEqual(row(main),head);
  DB.sql.prepare('UPDATE '+bp+' SET data=? WHERE test_id=? AND snapshot_id=? AND part=0').run(chunk.data,id,manifest.snapshot);
  assert.equal((await store.inspect(id)).disaster,true);
  assert.equal((await store.recoverDisaster(id,{revision:1,request:11,confirmed:true})).status,'restored');
  assert.deepEqual((await store.read(id)).state,saved.state);
  assert.equal((await store.commit(id,1,11,{kind:'wait',minutes:50})).status,'duplicate');
  await store.remove(id);
  for(const t of [main,parts,backup,bp])assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM '+t+' WHERE test_id=?').get(id).n,0);
 }finally{DB.sql.close()}
});

function fakeR2(){
 const objects=new Map();let n=0;
 return {objects,fail:false,async get(key){const o=objects.get(key);return o?{size:Buffer.byteLength(o.body),etag:o.etag,text:async()=>o.body}:null},
  async put(key,body,{onlyIf}={}){if(this.fail)throw Error('External unavailable');const o=objects.get(key);if(onlyIf?.etagDoesNotMatch==='*'&&o||onlyIf?.etagMatches!==undefined&&o?.etag!==onlyIf.etagMatches)return null;const next={body,etag:String(++n)};objects.set(key,next);return {etag:next.etag}},
  async delete(key){objects.delete(key)},
  pageSize:16,async list({prefix='',limit=16,cursor}={}){const keys=[...objects.keys()].filter(k=>k.startsWith(prefix)).sort(),start=cursor?Number(cursor):0,end=Math.min(keys.length,start+Math.min(limit,this.pageSize));return {objects:keys.slice(start,end).map(key=>({key,size:Buffer.byteLength(objects.get(key).body)})),truncated:end<keys.length,...(end<keys.length?{cursor:String(end)}:{})}}};
}
test('External R2 adapter restores exactly into entirely empty D1, rejects stale, tampered and unconfirmed copies',async()=>{
 const {externalBackup,externalFixture}=await import('./external-backup.js');
 const {serverSave}=await import('./server-save.js');
 const a=d1(),b=d1(),c=d1(),bucket=fakeR2(),external=externalBackup(bucket),id='test-'+crypto.randomUUID();
 try{
  const source=serverSave(a,{archiveThreshold:1});await source.init();await source.create(id,externalFixture());
  await external.sync(a,id);const initial=await external.read(id);
  await external.restore(c,id,{confirmed:true,revision:0,checksum:initial.checksum});
  await source.commit(id,0,10,{kind:'observe'});
  bucket.fail=true;await assert.rejects(()=>external.sync(a,id));assert.equal((await external.read(id)).snapshot.revision,0);
  bucket.fail=false;assert.equal((await external.sync(a,id)).status,'backed-up');
  assert.equal((await external.sync(c,id)).status,'stale');
  const saved=await external.read(id),expected=await source.exportExternal(id);
  const [k,obj]=[...bucket.objects.entries()][0];
  bucket.objects.set(k,{...obj,body:obj.body.replace('external-event-0','external-event-X')});
  await assert.rejects(()=>external.restore(b,id,{confirmed:true,revision:1,checksum:saved.checksum}));
  assert.equal(b.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get().n,0);
  bucket.objects.set(k,obj);
  // Destroy the source connection entirely; only external store survives.
  a.sql.close();
  await assert.rejects(()=>external.restore(b,id,{revision:1,checksum:saved.checksum}));
  await external.restore(b,id,{confirmed:true,revision:1,checksum:saved.checksum});
  const recovered=serverSave(b,{archiveThreshold:1});assert.deepEqual(await recovered.exportExternal(id),expected);
  await assert.rejects(()=>external.restore(b,id,{confirmed:true,revision:1,checksum:saved.checksum}));
  assert.equal((await recovered.commit(id,0,10,{kind:'wait',minutes:50})).status,'duplicate');
  assert.equal((await recovered.commit(id,1,11,{kind:'wait',minutes:1})).status,'committed');
  assert.equal((await recovered.read(id)).state.simulation.turn,2);
 }finally{try{a.sql.close()}catch{}b.sql.close();c.sql.close()}
});
test('External diagnostic and automatic canary are isolated, retry after outage and never recreate lost D1',async()=>{
 const {externalRecoveryDiagnostics,scheduledExternalBackup,CANARY_ID,externalBackup}=await import('./external-backup.js');
 const {serverSave}=await import('./server-save.js');
 const DB=d1(),empty=d1(),bucket=fakeR2();
 try{
  assert.equal((await scheduledExternalBackup({DB,BACKUP_BUCKET:bucket})).status,'disabled');
  const env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
  bucket.fail=true;await assert.rejects(()=>scheduledExternalBackup(env));
  bucket.fail=false;assert.equal((await scheduledExternalBackup(env)).status,'backed-up');
  assert.equal((await scheduledExternalBackup(env)).status,'unchanged');
  const store=serverSave(DB);assert.equal((await store.read(CANARY_ID)).state.simulation.turn,1);
  await store.cleanup(Date.now()+2*86400000);assert.ok(await store.read(CANARY_ID));
  const result=await externalRecoveryDiagnostics(DB,bucket);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
  assert.equal(bucket.objects.size,1);
  assert.equal((await scheduledExternalBackup({...env,DB:empty})).status,'recovery-required');
  assert.equal(await serverSave(empty).inspect(CANARY_ID),null);
  const selected=await externalBackup(bucket).read(CANARY_ID);
  assert.equal((await scheduledExternalBackup({...env,DB:empty,MLW_EXTERNAL_RESTORE_CONFIRM:'1:wrong'})).status,'recovery-required');
  assert.equal((await scheduledExternalBackup({...env,DB:empty,MLW_EXTERNAL_RESTORE_CONFIRM:selected.snapshot.revision+':'+selected.checksum})).status,'restored');
  assert.deepEqual(await serverSave(empty).exportExternal(CANARY_ID),selected.snapshot);
  assert.equal(DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name='mlw_players_v1'").get().n,0);
 }finally{DB.sql.close();empty.sql.close()}
});

test('Telegram external diagnostics distinguish unconfigured R2 from successful actual adapter checks',async()=>{
 const DB=d1(),bucket=fakeR2(),log=[],env={MLW_ADMIN_CHAT_ID:"42",DB};let seq=14000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'ext'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_external'));assert.match(log.at(-1).text,/R2 не подключён/);assert.doesNotMatch(log.at(-1).text,/✅/);
  env.BACKUP_BUCKET=bucket;env.MLW_EXTERNAL_SYNTHETIC='enabled';
  await click(button('diagnostics'));await click(button('diagnostics_external'));
  assert.equal((log.at(-1).text.match(/✅/g)||[]).length,9);assert.doesNotMatch(log.at(-1).text,/❌/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);assert.equal(bucket.objects.size,0);
 }finally{DB.sql.close()}
});

test('Scheduled backup evidence counts real slots once, reports failures, gaps and recovery; diagnostics cannot create evidence',async()=>{
 const {monitoredExternalBackup,backupHealth}=await import('./backup-health.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
 const base=1800000000000,slot=900000;
 try{
  assert.equal((await backupHealth(env,base)).status,'waiting');
  assert.equal(DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name='mlw_external_health_v1'").get().n,0);
  bucket.fail=true;await assert.rejects(()=>monitoredExternalBackup(env,base,()=>base+50));
  bucket.fail=false;await monitoredExternalBackup(env,base,()=>base+100);
  await monitoredExternalBackup(env,base,()=>base+200);
  await monitoredExternalBackup(env,base+2*slot,()=>base+2*slot+100);
  const h=await backupHealth(env,base+3*slot+100);
  assert.equal(h.observed,2);assert.equal(h.expected,3);assert.equal(h.missing,1);assert.equal(h.successful,2);assert.equal(h.attemptFailures,1);assert.equal(h.fresh,true);
  assert.equal(DB.sql.prepare('SELECT attempts FROM mlw_external_health_v1 WHERE slot=?').get(base).attempts,3);
  assert.equal((await backupHealth(env,base+6*slot)).fresh,false);
  await monitoredExternalBackup(env,base+8*86400000,()=>base+8*86400000+100);
  assert.equal(DB.sql.prepare('SELECT count(*) n FROM mlw_external_health_v1').get().n,1);
  assert.equal(DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name='mlw_players_v1'").get().n,0);
 }finally{DB.sql.close()}
});

test('Separate cloud recovery drill denies alias and nonempty target, restores synthetic save into independent empty DB twice',async()=>{
 const {separateRecoveryDiagnostics}=await import('./backup-health.js');
 const DB=d1(),RECOVERY_DB=d1(),invalid=d1(),bucket=fakeR2(),env={DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
 try{
  await assert.rejects(()=>separateRecoveryDiagnostics({...env,RECOVERY_DB:DB}));
  await assert.rejects(()=>separateRecoveryDiagnostics({...env,RECOVERY_DB:{...DB}}));
  invalid.sql.exec("CREATE TABLE unrelated (x TEXT); INSERT INTO unrelated VALUES ('keep')");
  await assert.rejects(()=>separateRecoveryDiagnostics({...env,RECOVERY_DB:invalid}));
  assert.equal(invalid.sql.prepare('SELECT x FROM unrelated').get().x,'keep');
  for(let i=0;i<2;i++){const checks=await separateRecoveryDiagnostics(env);assert.equal(Object.keys(checks).length,9);assert.ok(Object.values(checks).every(Boolean));}
  assert.equal(bucket.objects.size,0);
  for(const db of [DB,RECOVERY_DB])assert.equal(db.sql.prepare('SELECT count(*) n FROM mlw_save_diagnostics_v1').get().n,0);
  assert.equal(RECOVERY_DB.sql.prepare("SELECT purpose FROM mlw_recovery_marker_v1").get().purpose,'mlw-synthetic-recovery-v1');
  assert.equal(RECOVERY_DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('mlw_players_v1','mlw_sandbox_v1')").get().n,0);
 }finally{DB.sql.close();RECOVERY_DB.sql.close();invalid.sql.close()}
});

test('Telegram exposes read-only cron status and separate recovery only when isolated binding is provided',async()=>{
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),log=[],env={MLW_ADMIN_CHAT_ID:"42",DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};let seq=15000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'health'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_backup_health'));assert.match(log.at(-1).text,/Пока нет/);
  await click(button('diagnostics'));await click(button('diagnostics_separate_recovery'));assert.match(log.at(-1).text,/не подключена/);
  env.RECOVERY_DB=RECOVERY_DB;await click(button('diagnostics'));await click(button('diagnostics_separate_recovery'));
  assert.equal((log.at(-1).text.match(/✅/g)||[]).length,9);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
 }finally{DB.sql.close();RECOVERY_DB.sql.close()}
});

test('Synthetic scheduler endurance: 96 consecutive simulated 15-minute intervals keep one unchanged backup and no duplicate game turns',async()=>{
 const {monitoredExternalBackup,backupHealth}=await import('./backup-health.js');
 const {CANARY_ID}=await import('./external-backup.js'),{serverSave}=await import('./server-save.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
 const base=1800000000000,slot=900000;
 try{
  for(let i=0;i<96;i++){const t=base+i*slot;const result=await monitoredExternalBackup(env,t,()=>t+100);assert.equal(result.status,i===0?'backed-up':'unchanged')}
  const h=await backupHealth(env,base+96*slot);
  assert.equal(h.hours,24);assert.equal(h.expected,96);assert.equal(h.successful,96);assert.equal(h.missing,0);assert.equal(h.failed,0);assert.equal(h.attemptFailures,0);assert.equal(h.fresh,true);
  assert.equal(bucket.objects.size,1);assert.equal((await serverSave(DB).read(CANARY_ID)).state.simulation.turn,1);
 }finally{DB.sql.close()}
});

test('Immutable external revisions survive head corruption and refuse conflicts, missing versions or existing targets',async()=>{
 const {versionedExternalBackup,externalFixture,versionedRecoveryDiagnostics,CANARY_ID}=await import('./external-backup.js');
 const {serverSave}=await import('./server-save.js');
 const DB=d1(),target=d1(),bucket=fakeR2(),versions=versionedExternalBackup(bucket),id='test-'+crypto.randomUUID();
 try{
  const checks=await versionedRecoveryDiagnostics(DB,bucket);
  assert.equal(Object.keys(checks).length,10);assert.ok(Object.values(checks).every(Boolean),JSON.stringify(checks));assert.equal(bucket.objects.size,0);
  const source=serverSave(DB,{archiveThreshold:1});await source.init();await source.create(id,externalFixture());
  await versions.sync(DB,id);const first=await versions.read(id,0),k=[...bucket.objects.keys()][0];
  assert.equal((await versions.sync(DB,id)).status,'unchanged');
  await source.commit(id,0,10,{kind:'observe'});
  bucket.fail=true;await assert.rejects(()=>versions.sync(DB,id));bucket.fail=false;
  assert.equal((await versions.read(id,0)).checksum,first.checksum);assert.equal(await versions.read(id,1),null);
  await versions.sync(DB,id);const second=await versions.read(id,1);
  // Corruption of one immutable revision must not cause replacement or fallback.
  await bucket.put(k,'damaged');await assert.rejects(()=>versions.read(id,0));
  await assert.rejects(()=>versions.restore(target,id,{confirmed:true,revision:0,checksum:first.checksum}));
  assert.equal(target.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get().n,0);
  await versions.restore(target,id,{confirmed:true,revision:1,checksum:second.checksum});
  assert.deepEqual(await serverSave(target).exportExternal(id),second.snapshot);
  assert.equal(bucket.objects.get(k).body,'damaged');
  await assert.rejects(()=>versions.removeDiagnostic(CANARY_ID,[0]));
  assert.ok(await versions.removeDiagnostic(id,[0,1]));
 }finally{DB.sql.close();target.sql.close()}
});

test('Telegram version diagnostics run only synthetic data, preserve profile and leave scheduled backup untouched',async()=>{
 const {scheduledExternalBackup}=await import('./external-backup.js');
 const DB=d1(),bucket=fakeR2(),log=[],env={MLW_ADMIN_CHAT_ID:"42",DB};let seq=16000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'versions'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_backup_versions'));assert.match(log.at(-1).text,/R2 не подключён/);assert.doesNotMatch(log.at(-1).text,/✅/);
  env.BACKUP_BUCKET=bucket;env.MLW_EXTERNAL_SYNTHETIC='enabled';await scheduledExternalBackup(env);
  const before=[...bucket.objects.entries()];
  await click(button('diagnostics'));await click(button('diagnostics_backup_versions'));
  assert.equal((log.at(-1).text.match(/✅/g)||[]).length,10,log.at(-1).text);
  assert.doesNotMatch(log.at(-1).text,/❌/);
  assert.deepEqual([...bucket.objects.entries()],before);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
 }finally{DB.sql.close()}
});

test('Automatic immutable series: retry failed write, bounded scheduled turns, paginated catalog and no automatic recreation',async()=>{
 const {scheduledVersionBackup,automaticVersionCatalog,versionedExternalBackup,VERSION_CANARY_ID,CANARY_ID}=await import('./external-backup.js');
 const {monitoredExternalBackup,backupHealth}=await import('./backup-health.js');
 const {serverSave}=await import('./server-save.js');
 const DB=d1(),lost=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled'},base=1800000000000,slot=900000;
 const versions=versionedExternalBackup(bucket);bucket.pageSize=1;
 try{
  assert.equal((await scheduledVersionBackup({...env,MLW_EXTERNAL_VERSIONS:'disabled'},base)).status,'disabled');
  assert.equal((await automaticVersionCatalog(env)).status,'empty');
  await monitoredExternalBackup(env,base,()=>base+100);
  const oldBefore=await serverSave(DB).exportExternal(CANARY_ID);
  bucket.fail=true;await assert.rejects(()=>scheduledVersionBackup(env,base));
  assert.equal((await serverSave(DB).read(VERSION_CANARY_ID)).revision,0);
  bucket.fail=false;assert.equal((await scheduledVersionBackup(env,base)).revision,1);
  assert.equal((await scheduledVersionBackup(env,base)).revision,1);
  assert.equal((await automaticVersionCatalog(env)).verified,2);
  assert.equal((await scheduledVersionBackup(env,base+slot)).revision,2);
  const catalog=await automaticVersionCatalog(env);
  assert.equal(catalog.status,'ready');assert.deepEqual(catalog.entries.map(e=>e.revision),[0,1,2]);assert.equal(catalog.verified,3);
  const before=[...bucket.objects.entries()];
  for(let i=2;i<8;i++)assert.equal((await scheduledVersionBackup(env,base+i*slot)).status,'complete');
  assert.deepEqual([...bucket.objects.entries()],before);
  assert.deepEqual(await serverSave(DB).exportExternal(CANARY_ID),oldBefore);
  assert.equal((await backupHealth(env,base+slot)).expected,1);
  assert.equal((await scheduledVersionBackup({...env,DB:lost},base+slot)).status,'recovery-required');
  assert.equal(await serverSave(lost).inspect(VERSION_CANARY_ID),null);
  const key=before.find(([k])=>k.includes(VERSION_CANARY_ID)&&k.endsWith('/rev-0.json'))[0];
  const good=bucket.objects.get(key);await bucket.put(key,'damaged');
  assert.equal((await automaticVersionCatalog(env)).entries[0].status,'unverified');
  await assert.rejects(()=>scheduledVersionBackup(env,base+slot));
  assert.equal(bucket.objects.get(key).body,'damaged');
  bucket.objects.set(key,good);await bucket.delete(key);
  assert.equal((await automaticVersionCatalog(env)).entries[0].status,'missing');
  await assert.rejects(()=>scheduledVersionBackup(env,base+slot));
  assert.equal(await versions.read(VERSION_CANARY_ID,0),null);
  await assert.rejects(()=>versions.removeDiagnostic(VERSION_CANARY_ID,[1,2]));
  assert.equal((await serverSave(DB).read(VERSION_CANARY_ID)).state.simulation.turn,2);
 }finally{DB.sql.close();lost.sql.close()}
});

test('Automatic version catalog is read-only in Telegram and distinguishes incomplete, valid and damaged series',async()=>{
 const {scheduledVersionBackup,VERSION_CANARY_ID}=await import('./external-backup.js');
 const DB=d1(),bucket=fakeR2(),env={MLW_ADMIN_CHAT_ID:"42",DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'},log=[];let seq=17000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'cat'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_version_catalog'));assert.match(log.at(-1).text,/не включены/);
  env.MLW_EXTERNAL_VERSIONS='enabled';
  await click(button('diagnostics'));await click(button('diagnostics_version_catalog'));assert.match(log.at(-1).text,/Проверено 0 из 3/);
  assert.equal(bucket.objects.size,0);
  await scheduledVersionBackup(env,1800000000000);await scheduledVersionBackup(env,1800000900000);
  const before=[...bucket.objects.entries()];
  await click(button('diagnostics'));await click(button('diagnostics_version_catalog'));assert.match(log.at(-1).text,/Проверено 3 из 3/);assert.equal((log.at(-1).text.match(/✅/g)||[]).length,3);
  assert.deepEqual([...bucket.objects.entries()],before);
  await bucket.put(before.find(([k])=>k.includes(VERSION_CANARY_ID)&&k.endsWith('/rev-1.json'))[0],'bad data');
  await click(button('diagnostics'));await click(button('diagnostics_version_catalog'));assert.match(log.at(-1).text,/Проверено 2 из 3/);assert.match(log.at(-1).text,/❌/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
 }finally{DB.sql.close()}
});

test('Automatic revision retry after accepted turn and failed R2 write repairs only the unbacked current revision',async()=>{
 const {scheduledVersionBackup,automaticVersionCatalog,VERSION_CANARY_ID}=await import('./external-backup.js');
 const {serverSave}=await import('./server-save.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled'},base=1800000000000;
 const put=bucket.put.bind(bucket);let fail=true;
 bucket.put=async(key,...args)=>{if(fail&&key.includes(VERSION_CANARY_ID)&&key.endsWith('/rev-1.json'))throw Error('Simulated outage after D1 commit');return put(key,...args)};
 try{
  await assert.rejects(()=>scheduledVersionBackup(env,base));
  assert.equal((await automaticVersionCatalog(env)).verified,1);
  const accepted=await serverSave(DB).exportExternal(VERSION_CANARY_ID);
  assert.equal(accepted.revision,1);
  fail=false;
  assert.equal((await scheduledVersionBackup(env,base)).revision,1);
  assert.deepEqual(await serverSave(DB).exportExternal(VERSION_CANARY_ID),accepted);
  assert.equal((await automaticVersionCatalog(env)).verified,2);
  assert.equal((await scheduledVersionBackup(env,base+900000)).revision,2);
  assert.equal((await automaticVersionCatalog(env)).status,'ready');
 }finally{DB.sql.close()}
});

test('Worker scheduled entry executes both separate synthetic backup series without Telegram credentials',async()=>{
 const {automaticVersionCatalog,CANARY_ID,VERSION_CANARY_ID}=await import('./external-backup.js');
 const {backupHealth}=await import('./backup-health.js'),{serverSave}=await import('./server-save.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled'},slot=900000,base=Math.floor(Date.now()/slot)*slot;
 try{
  await worker.scheduled({scheduledTime:base},env);
  await worker.scheduled({scheduledTime:base+slot},env);
  assert.equal((await automaticVersionCatalog(env)).status,'ready');
  assert.equal((await serverSave(DB).read(CANARY_ID)).state.simulation.turn,1);
  assert.equal((await serverSave(DB).read(VERSION_CANARY_ID)).state.simulation.turn,2);
  assert.equal((await backupHealth(env,base+2*slot)).successful,2);
  assert.equal(DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name='mlw_players_v1'").get().n,0);
 }finally{DB.sql.close()}
});

test('Independent mirror survives total synthetic primary and R2 loss without regeneration, verifies and restores all three revisions',async()=>{
 const {automaticVersionCatalog,VERSION_CANARY_ID,CANARY_ID}=await import('./external-backup.js');
 const {independentMirrorCatalog,independentRecoveryDiagnostics,scheduledVersionAndMirror,syncIndependentMirror}=await import('./independent-backup.js');
 const {serverSave}=await import('./server-save.js');
 const DB=d1(),RECOVERY_DB=d1(),lost=d1(),bucket=fakeR2(),emptyBucket=fakeR2(),slot=900000,base=Math.floor(Date.now()/slot)*slot;
 const flags={MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled',MLW_INDEPENDENT_MIRROR:'enabled'},env={DB,RECOVERY_DB,BACKUP_BUCKET:bucket,...flags};
 const isolated={RECOVERY_DB,...flags};
 try{
  assert.equal((await independentMirrorCatalog(isolated)).verified,0);
  for(let i=0;i<3;i++)await worker.scheduled({scheduledTime:base+i*slot},env);
  const catalog=await independentMirrorCatalog(isolated),r2=await automaticVersionCatalog(env);
  assert.equal(catalog.status,'ready');
  assert.deepEqual(catalog.entries.map(e=>e.checksum),r2.entries.map(e=>e.checksum));
  assert.ok(catalog.entries.every(e=>e.parts>=3));
  await syncIndependentMirror(env,base+3*slot);
  assert.deepEqual(await independentMirrorCatalog(isolated),catalog);
  await serverSave(DB).cleanup(Date.now()+2*86400000);
  assert.ok(await serverSave(DB).inspect(VERSION_CANARY_ID));assert.ok(await serverSave(DB).inspect(CANARY_ID));
  await assert.rejects(()=>scheduledVersionAndMirror({...env,DB:lost,BACKUP_BUCKET:emptyBucket},base+4*slot),/recovery required/);
  assert.equal(await serverSave(lost).inspect(VERSION_CANARY_ID),null);assert.equal(emptyBucket.objects.size,0);
  // Only mocks: remove all R2 data, then deny any access to R2 or primary.
  bucket.objects.clear();
  const checks=await independentRecoveryDiagnostics(isolated);
  assert.equal(Object.keys(checks).length,8);assert.ok(Object.values(checks).every(Boolean),JSON.stringify(checks));
  assert.deepEqual(await independentMirrorCatalog(isolated),catalog);
  assert.equal(RECOVERY_DB.sql.prepare('SELECT count(*) n FROM mlw_save_diagnostics_v1').get().n,0);
  const part=RECOVERY_DB.sql.prepare('SELECT body FROM mlw_independent_mirror_parts_v1 WHERE revision=2 AND part=0').get();
  RECOVERY_DB.sql.prepare('UPDATE mlw_independent_mirror_parts_v1 SET body=? WHERE revision=2 AND part=0').run('corrupt');
  assert.equal((await independentMirrorCatalog(isolated)).entries[2].status,'unverified');
  await assert.rejects(()=>independentRecoveryDiagnostics(isolated));
  assert.equal(RECOVERY_DB.sql.prepare('SELECT body FROM mlw_independent_mirror_parts_v1 WHERE revision=2 AND part=0').get().body,'corrupt');
  RECOVERY_DB.sql.prepare('UPDATE mlw_independent_mirror_parts_v1 SET body=? WHERE revision=2 AND part=0').run(part.body);
  assert.deepEqual(await independentMirrorCatalog(isolated),catalog);
  await assert.rejects(()=>syncIndependentMirror({...env,RECOVERY_DB:DB},base));
  await assert.rejects(()=>syncIndependentMirror({...env,RECOVERY_DB:{...DB}},base));
 }finally{DB.sql.close();RECOVERY_DB.sql.close();lost.sql.close()}
});

test('Independent mirror batch failure is atomic and retry preserves the original checksum',async()=>{
 const {scheduledVersionAndMirror,independentMirrorCatalog}=await import('./independent-backup.js');
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),env={DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled',MLW_INDEPENDENT_MIRROR:'enabled'},base=1800000000000;
 const prepare=RECOVERY_DB.prepare.bind(RECOVERY_DB);let fail=true;
 RECOVERY_DB.prepare=q=>{const stmt=prepare(q);if(fail&&q.startsWith('INSERT OR IGNORE INTO mlw_independent_mirror_parts_v1'))stmt.runSync=()=>{throw Error('Simulated failed part')};return stmt};
 try{
  await assert.rejects(()=>scheduledVersionAndMirror(env,base),/failed part/);
  assert.equal((await independentMirrorCatalog(env)).verified,0);
  assert.equal(RECOVERY_DB.sql.prepare('SELECT count(*) n FROM mlw_independent_mirror_v1').get().n,0);
  assert.equal(RECOVERY_DB.sql.prepare('SELECT count(*) n FROM mlw_independent_mirror_parts_v1').get().n,0);
  fail=false;await scheduledVersionAndMirror(env,base);
  assert.equal((await independentMirrorCatalog(env)).verified,1);
 }finally{DB.sql.close();RECOVERY_DB.sql.close()}
});

test('Independent mirror Telegram panels show only verified synthetic results and preserve user state',async()=>{
 const {scheduledVersionAndMirror}=await import('./independent-backup.js');
 const {separateRecoveryDiagnostics}=await import('./backup-health.js');
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),env={MLW_ADMIN_CHAT_ID:"42",DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled'},log=[];let seq=18000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'mirror'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  await click(button('diagnostics_independent_mirror'));assert.match(log.at(-1).text,/не подключено или не включено/);
  env.MLW_INDEPENDENT_MIRROR='enabled';
  await click(button('diagnostics'));await click(button('diagnostics_independent_restore'));assert.match(log.at(-1).text,/Проверено 0 из 3/);
  const base=1800000000000;
  for(let i=0;i<3;i++)await scheduledVersionAndMirror(env,base+i*900000);
  const before=[...bucket.objects.entries()];
  // Existing recovery drill remains compatible with the new tables.
  assert.ok(Object.values(await separateRecoveryDiagnostics(env)).every(Boolean));
  assert.deepEqual([...bucket.objects.entries()],before);
  delete env.BACKUP_BUCKET;
  await click(button('diagnostics'));await click(button('diagnostics_independent_mirror'));assert.match(log.at(-1).text,/Проверено 3 из 3/);
  await click(button('diagnostics'));await click(button('diagnostics_independent_restore'));assert.equal((log.at(-1).text.match(/✅/g)||[]).length,8);assert.match(log.at(-1).text,/Личная история не запущена/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
  assert.deepEqual([...bucket.objects.entries()],before);
 }finally{DB.sql.close();RECOVERY_DB.sql.close()}
});

test('Portable synthetic export and offline recovery survive complete loss of cloud bindings',async()=>{
 const {scheduledVersionAndMirror}=await import('./independent-backup.js');
 const {buildPortableBackup,verifyPortableBackup,portableHash,restorePortableRevision}=await import('./portable-backup.js');
 const {VERSION_CANARY_ID}=await import('./external-backup.js');
 const {serverSave}=await import('./server-save.js');
 const {sqliteAdapter}=await import('./offline-recovery.mjs');
 const {spawnSync}=await import('node:child_process');
 const {join}=await import('node:path');
 const dir=fs.mkdtempSync(join(process.cwd(),'.mlw-portable-'));
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),env={DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled',MLW_INDEPENDENT_MIRROR:'enabled'};
 let closed=false;
 try{
  await assert.rejects(()=>buildPortableBackup(env));
  for(let i=0;i<3;i++)await scheduledVersionAndMirror(env,1800000000000+i*900000);
  const archive=await buildPortableBackup({...env,DB:undefined,BACKUP_BUCKET:undefined});
  const verified=await verifyPortableBackup(archive.body,archive.fileChecksum);
  assert.equal(verified.entries.length,3);
  await assert.rejects(()=>verifyPortableBackup(archive.body+' ',archive.fileChecksum));
  const damaged=JSON.parse(archive.body);damaged.entries[2].body+='x';
  const body=JSON.stringify(damaged);await assert.rejects(async()=>verifyPortableBackup(body,await portableHash(body)));
  const missing=JSON.parse(archive.body);missing.entries.pop();
  const partial=JSON.stringify(missing);await assert.rejects(async()=>verifyPortableBackup(partial,await portableHash(partial)));
  const reordered=JSON.parse(archive.body);reordered.entries.reverse();
  const rearranged=JSON.stringify(reordered);await assert.rejects(async()=>verifyPortableBackup(rearranged,await portableHash(rearranged)));
  // Close all cloud stand-ins before the offline process is invoked.
  DB.sql.close();RECOVERY_DB.sql.close();closed=true;bucket.objects.clear();
  const file=join(dir,'archive.json');fs.writeFileSync(file,archive.body);
  const cli=(...args)=>spawnSync(process.execPath,['offline-recovery.mjs',...args],{encoding:'utf8',env:{PATH:process.env.PATH}});
  const check=cli('verify',file,archive.fileChecksum);assert.equal(check.status,0,check.stderr);assert.equal(JSON.parse(check.stdout).entries.length,3);
  for(const revision of [0,1,2]){
   const out=join(dir,'restored-'+revision+'.sqlite'),selected=verified.entries[revision];
   const args=['restore',file,archive.fileChecksum,String(revision),selected.checksum,out];
   assert.notEqual(cli(...args).status,0);assert.equal(fs.existsSync(out),false);
   assert.notEqual(cli('restore',file,archive.fileChecksum,String(revision),'0'.repeat(64),out,'--confirm').status,0);assert.equal(fs.existsSync(out),false);
   const result=cli(...args,'--confirm');assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).exact,true);
   const bytes=fs.readFileSync(out);assert.notEqual(cli(...args,'--confirm').status,0);assert.deepEqual(fs.readFileSync(out),bytes);
   const sql=new DatabaseSync(out);
   try{
    const store=serverSave(sqliteAdapter(sql),{archiveThreshold:1});
    assert.deepEqual(await store.exportExternal(VERSION_CANARY_ID),selected.snapshot);
    await assert.rejects(()=>restorePortableRevision(sqliteAdapter(sql),archive.body,{fileChecksum:archive.fileChecksum,revision,revisionChecksum:selected.checksum,confirmed:true}));
    if(revision===2){
     assert.equal((await store.commit(VERSION_CANARY_ID,1,selected.snapshot.request,{kind:'observe'})).status,'duplicate');
     assert.equal((await store.commit(VERSION_CANARY_ID,2,selected.snapshot.request+1,{kind:'wait',minutes:1})).status,'committed');
    }
   }finally{sql.close()}
  }
 }finally{if(!closed){DB.sql.close();RECOVERY_DB.sql.close()}fs.rmSync(dir,{recursive:true,force:true})}
});

test('Portable Telegram delivery is owner-only, explicit, synthetic and leaves profiles unchanged',async()=>{
 const {scheduledVersionAndMirror}=await import('./independent-backup.js');
 const {verifyPortableBackup}=await import('./portable-backup.js');
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),env={MLW_ADMIN_CHAT_ID:"42",DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled',MLW_INDEPENDENT_MIRROR:'enabled'},log=[];
 let seq=19000,failDelivery=false;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendDocument'&&failDelivery)throw Error('delivery failed');log.push({m,b})});
 const msg=(id,text)=>run({update_id:++seq,message:{from:{id},chat:{id,type:'private'},text}});
 const click=(id,data)=>run({update_id:++seq,callback_query:{id:'portable'+seq,from:{id},message:{chat:{id,type:'private'}},data}});
 const last=()=>log.filter(x=>x.m==='sendMessage').at(-1).b;
 const button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 const docs=()=>log.filter(x=>x.m==='sendDocument');
 try{
  for(const id of [42,43]){await msg(id,'/start');await click(id,'consent~0')}
  await msg(42,'/admin');await click(42,button('diagnostics'));await click(42,button('diagnostics_portable'));assert.match(last().text,/Экспорт выключен/);
  const profiles=DB.sql.prepare('SELECT * FROM mlw_players_v1').all();
  for(let i=0;i<3;i++)await scheduledVersionAndMirror(env,1800000000000+i*900000);
  env.MLW_PORTABLE_EXPORT_CHAT_ID='42';delete env.BACKUP_BUCKET;
  await msg(42,'/admin');await click(42,button('diagnostics'));await click(42,button('diagnostics_portable'));
  const exportButton=button('diagnostics_portable_export');assert.equal(docs().length,0);
  await click(43,exportButton);assert.equal(docs().length,0);
  await msg(43,'/admin');assert.match(last().text,/только назначенному владельцу/);
  failDelivery=true;await click(42,exportButton);assert.match(last().text,/Экспорт не подтверждён/);assert.equal(docs().length,0);
  failDelivery=false;await click(42,exportButton);assert.equal(docs().length,1);
  const form=docs()[0].b;assert.equal(form.get('chat_id'),'42');
  const sha=form.get('caption').match(/SHA-256 файла: ([a-f0-9]{64})/)[1];
  assert.equal((await verifyPortableBackup(await form.get('document').text(),sha)).entries.length,3);
  assert.match(last().text,/требует скачивания/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),profiles);
 }finally{DB.sql.close();RECOVERY_DB.sql.close()}
});

test('Technical admin is fail-closed, checked on every callback before storage and isolated from player data',async()=>{
 const DB=d1(),env={DB,MLW_ADMIN_CHAT_ID:'42'},log=[];
 let seq=21000,aiCalls=0;
 env.AI={run:async()=>{aiCalls++;throw Error('Unexpected AI')}};
 const invoke=(u,e=env)=>onGameUpdate(e,{update_id:++seq,...u},async(_e,m,b)=>log.push({m,b}));
 const message=(id,text,e=env)=>invoke({message:{from:{id},chat:{id,type:'private'},text}},e);
 const callback=(id,data,e=env,chat=id,type='private')=>invoke({callback_query:{id:'a'+seq,from:{id},message:{chat:{id:chat,type}},data}},e);
 const last=()=>log.filter(x=>x.m==='sendMessage').at(-1).b;
 const button=p=>last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 const rows=()=>DB.sql.prepare('SELECT * FROM mlw_players_v1 ORDER BY telegram_id').all();
 try{
  // An unauthorized call must not even need a database.
  for(const bad of [undefined,'',' 42','042',42,'43,42']){
   await message(42,'/admin',{MLW_ADMIN_CHAT_ID:bad});
   assert.match(last().text,/только назначенному владельцу/);
  }
  for(const id of [42,43]){
   await message(id,'/start');await callback(id,'consent~0');
  }
  await message(42,'/menu');const adminButton=button('admin');
  await callback(42,adminButton);await callback(42,button('diagnostics'));
  const routes=last().reply_markup.inline_keyboard.flat().filter(b=>b.callback_data.startsWith('diagnostics_')).map(b=>b.callback_data.split('~')[0]);
  const ownerRevision=adminButton.split('~')[1];
  await message(43,'/menu');assert.equal(last().reply_markup.inline_keyboard.flat().some(b=>b.callback_data.startsWith('admin~')),false);
  const support=button('support'),userRevision=support.split('~')[1];
  await callback(43,support);assert.doesNotMatch(JSON.stringify(last()),/diagnostics/);
  const before=rows();
  await message(43,'/admin@multiverselivingworldbot');assert.match(last().text,/только назначенному владельцу/);
  for(const route of ['admin','diagnostics','diagnostics_portable_export',...routes]){
   for(const rev of [ownerRevision,userRevision]){
    await callback(43,route+'~'+rev,{MLW_ADMIN_CHAT_ID:'42'});
    assert.match(last().text,/только назначенному владельцу/);
   }
  }
  await callback(42,adminButton,{MLW_ADMIN_CHAT_ID:'43'});assert.match(last().text,/только назначенному владельцу/);
  const count=log.length;await callback(43,adminButton,env,42);await callback(42,adminButton,env,42,'group');assert.equal(log.length,count);
  assert.deepEqual(rows(),before);assert.equal(aiCalls,0);assert.equal(log.some(x=>x.m==='sendDocument'),false);
  await message(43,'/sandbox');assert.match(last().text,/Искусственный персонаж/);
 }finally{DB.sql.close()}
});

test('Rolling 24-hour release gate does not hide historical gaps or count incomplete intervals',async()=>{
 const {backupHealth,monitoredExternalBackup}=await import('./backup-health.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
 const base=1800000000000,slot=900000;
 try{
  await monitoredExternalBackup(env,base,()=>base+100);
  // Three old gaps, followed by a fully successful 24-hour interval.
  const insert=DB.sql.prepare('INSERT INTO mlw_external_health_v1 VALUES (?,?,?,?,?,?,?)');
  for(let i=4;i<=100;i++)insert.run(base+i*slot,base+i*slot+100,'unchanged',1,1,0,1);
  const h=await backupHealth(env,base+100*slot+200);
  assert.equal(h.missing,3);assert.deepEqual(h.missingSlots,[base+slot,base+2*slot,base+3*slot]);
  assert.equal(h.day.expected,96);assert.equal(h.day.successful,96);assert.equal(h.ready24,true);
  DB.sql.prepare('DELETE FROM mlw_external_health_v1 WHERE slot=?').run(base+99*slot);
  const missing=await backupHealth(env,base+100*slot+200);
  assert.equal(missing.day.missing,1);assert.equal(missing.ready24,false);assert.equal(missing.lastCompletedMissing,true);
  insert.run(base+99*slot,base+99*slot+100,'unchanged',1,2,1,1);
  const retry=await backupHealth(env,base+100*slot+200);
  assert.equal(retry.day.successful,96);assert.equal(retry.day.attemptFailures,1);assert.equal(retry.ready24,false);
  DB.sql.prepare('UPDATE mlw_external_health_v1 SET failures=0 WHERE slot=?').run(base+99*slot);
  DB.sql.prepare('UPDATE mlw_external_health_v1 SET failures=1 WHERE slot=?').run(base+100*slot);
  assert.equal((await backupHealth(env,base+100*slot+200)).ready24,false);
  DB.sql.prepare('DELETE FROM mlw_external_health_v1 WHERE slot<?').run(base+10*slot);
  assert.equal((await backupHealth(env,base+100*slot+200)).day.expected,90);
  assert.equal((await backupHealth(env,base+100*slot+200)).ready24,false);
 }finally{DB.sql.close()}
});

test('Same-slot retry is bounded and preserves failed attempt evidence; never retries a recovery-required decision',async()=>{
 const {retryScheduledBackup,monitoredExternalBackup,backupHealth}=await import('./backup-health.js');
 const {CANARY_ID}=await import('./external-backup.js'),{serverSave}=await import('./server-save.js');
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled'};
 const base=1800000000000;let waits=0,attempts=0;
 try{
  bucket.fail=true;
  const result=await retryScheduledBackup(()=>{attempts++;return monitoredExternalBackup(env,base,()=>base+50+attempts)},{
   wait:async()=>{waits++;bucket.fail=false}
  });
  assert.equal(result.status,'backed-up');assert.equal(waits,1);assert.equal(attempts,2);
  const h=await backupHealth(env,base+900000);
  assert.equal(h.successful,1);assert.equal(h.attemptFailures,1);
  assert.equal((await serverSave(DB).read(CANARY_ID)).state.simulation.turn,1);
  let exhausted=0;await assert.rejects(()=>retryScheduledBackup(async()=>{exhausted++;throw Error('offline')},{wait:async()=>{}}));assert.equal(exhausted,2);
  let refused=0;await assert.rejects(()=>retryScheduledBackup(async()=>{refused++;throw Object.assign(Error('recovery required'),{recoveryRequired:true})},{wait:async()=>assert.fail('must not retry')}));
  assert.equal(refused,1);
 }finally{DB.sql.close()}
});

test('Opt-in synthetic backup alerts only reach configured owner and cannot duplicate within a six-hour UTC bucket',async()=>{
 const {alertBackupIssue}=await import('./backup-health.js');
 const DB=d1(),log=[],env={DB,TELEGRAM_BOT_TOKEN:'fake',MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_ADMIN_CHAT_ID:'42'};
 const send=async(_e,m,b)=>log.push({m,b}),base=1800000000000;
 try{
  assert.equal(await alertBackupIssue(env,send,base,['gap']),false);
  env.MLW_BACKUP_ALERTS='enabled';
  for(const bad of [undefined,'0','42x','-42',42])assert.equal(await alertBackupIssue({...env,MLW_ADMIN_CHAT_ID:bad},send,base,['gap']),false);
  assert.equal(await alertBackupIssue(env,send,base,[]),false);
  assert.equal(await alertBackupIssue(env,send,base,['unknown']),false);
  const results=await Promise.all([alertBackupIssue(env,send,base,['gap']),alertBackupIssue(env,send,base,['external'])]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(log.length,1);assert.equal(log[0].b.chat_id,'42');assert.match(log[0].b.text,/синтетическое резервирование/);
  assert.equal(await alertBackupIssue(env,send,base+6*3600000,['mirror']),true);
  assert.equal(log.length,2);
  assert.equal(DB.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('mlw_players_v1','mlw_sandbox_v1')").get().n,0);
 }finally{DB.sql.close()}
});

test('Health panel displays clean recent day separately from historical gap with UTC evidence; read-only synthetic monitoring',async()=>{
 const {monitoredExternalBackup}=await import('./backup-health.js');
 const slot=900000,current=Math.floor(Date.now()/slot)*slot,base=current-100*slot;
 const DB=d1(),bucket=fakeR2(),env={DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_ADMIN_CHAT_ID:'42'},log=[];
 let seq=19000;
 const run=u=>onGameUpdate(env,u,async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({update_id:++seq,message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({update_id:++seq,callback_query:{id:'roll'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  await monitoredExternalBackup(env,base,()=>base+100);
  const insert=DB.sql.prepare('INSERT INTO mlw_external_health_v1 VALUES (?,?,?,?,?,?,?)');
  for(let i=4;i<100;i++)insert.run(base+i*slot,base+i*slot+100,'unchanged',1,1,0,1);
  const before=DB.sql.prepare('SELECT * FROM mlw_external_health_v1 ORDER BY slot').all();
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));await click(button('diagnostics_backup_health'));
  assert.match(log.at(-1).text,/96 завершённых интервалов без сбоев/);
  assert.match(log.at(-1).text,/пропущенных: 3/);
  assert.match(log.at(-1).text,/Причина не установлена/);
  assert.match(log.at(-1).text,/Личная история не запущена/);
  assert.deepEqual(DB.sql.prepare('SELECT * FROM mlw_external_health_v1 ORDER BY slot').all(),before);
 }finally{DB.sql.close()}
});

test('Public HTTP liveness is method and host restricted and never reads bindings',async()=>{
 const env=new Proxy({},{get(){throw Error('Unexpected environment access')}});
 const root='https://multiverse-living-world.sulimps5.workers.dev';
 const get=await worker.fetch(new Request(root+'/healthz'),env);
 assert.equal(get.status,200);assert.equal(await get.text(),'mlw-liveness-v1');
 assert.equal(get.headers.get('cache-control'),'no-store');
 const head=await worker.fetch(new Request(root+'/healthz',{method:'HEAD'}),env);
 assert.equal(head.status,200);assert.equal(await head.text(),'');
 for(const method of ['POST','PUT','DELETE','OPTIONS']){
  const res=await worker.fetch(new Request(root+'/healthz',{method}),env);
  assert.equal(res.status,405);assert.equal(res.headers.get('allow'),'GET, HEAD');
 }
 assert.equal((await worker.fetch(new Request('https://other.invalid/healthz'),env)).status,404);
});

test('Release readiness checks synthetic data, matching revisions and actual health; never authorizes public story',async()=>{
 const {releaseReadiness,matchingCanaryCatalogs,readinessText}=await import('./release-readiness.js');
 const {automaticVersionCatalog}=await import('./external-backup.js');
 const {independentMirrorCatalog}=await import('./independent-backup.js');
 const DB=d1(),RECOVERY_DB=d1(),bucket=fakeR2(),step=900000;
 const base=Math.floor(Date.now()/step)*step-96*step;
 const env={DB,RECOVERY_DB,BACKUP_BUCKET:bucket,MLW_EXTERNAL_SYNTHETIC:'enabled',MLW_EXTERNAL_VERSIONS:'enabled',MLW_INDEPENDENT_MIRROR:'enabled',MLW_ADMIN_CHAT_ID:'42'};
 const log=[];let seq=42000;
 const run=u=>onGameUpdate(env,{update_id:++seq,...u},async(_e,m,b)=>{if(m==='sendMessage')log.push(b)});
 const msg=text=>run({message:{from:{id:42},chat:{id:42,type:'private'},text}});
 const click=data=>run({callback_query:{id:'r'+seq,from:{id:42},message:{chat:{id:42,type:'private'}},data}});
 const button=p=>log.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data.startsWith(p+'~')).callback_data;
 try{
  const empty=await releaseReadiness({},async()=>false,base);
  assert.equal(empty.publicReleaseReady,false);assert.equal(empty.dayVerified,false);assert.equal(empty.catalogsMatch,false);
  for(let i=0;i<3;i++)await worker.scheduled({scheduledTime:base+i*step},env);
  const update=DB.sql.prepare('UPDATE mlw_external_health_v1 SET finished=? WHERE slot=?');
  for(let i=0;i<3;i++)update.run(base+i*step+100,base+i*step);
  const insert=DB.sql.prepare('INSERT INTO mlw_external_health_v1 VALUES (?,?,?,?,?,?,?)');
  for(let i=3;i<96;i++)insert.run(base+i*step,base+i*step+100,'unchanged',1,1,0,1);
  const now=base+96*step;
  const good=await releaseReadiness(env,async()=>true,now);
  assert.deepEqual(good,{packageVerified:true,dayVerified:true,historicalMissing:0,r2Verified:true,recoveryIsolated:true,mirrorVerified:true,catalogsMatch:true,publicReleaseReady:false});
  assert.match(readinessText(good),/Публичный игровой релиз не готов/);
  const r2=await automaticVersionCatalog(env),mirror=await independentMirrorCatalog(env);
  mirror.entries[2].checksum='a'.repeat(64);
  assert.equal(matchingCanaryCatalogs(r2,mirror),false);
  const alias=await releaseReadiness({...env,RECOVERY_DB:DB},async()=>true,now);
  assert.equal(alias.recoveryIsolated,false);assert.equal(alias.catalogsMatch,false);
  // The admin panel cannot mutate synthetic profile rows or backup records.
  await msg('/start');await click('consent~0');await msg('/admin');await click(button('diagnostics'));
  const snapshot=()=>[DB.sql.prepare('SELECT * FROM mlw_players_v1').all(),DB.sql.prepare('SELECT * FROM mlw_external_health_v1').all(),RECOVERY_DB.sql.prepare('SELECT * FROM mlw_independent_mirror_v1').all(),[...bucket.objects.keys()]];
  const before=snapshot();await click(button('diagnostics_release_readiness'));
  assert.match(log.at(-1).text,/ГОТОВНОСТЬ К РЕЛИЗУ/);assert.match(log.at(-1).text,/Публичный игровой релиз не готов/);assert.match(log.at(-1).text,/Личная история не запущена/);
  assert.deepEqual(snapshot(),before);
  RECOVERY_DB.sql.prepare('UPDATE mlw_independent_mirror_parts_v1 SET body=? WHERE revision=2 AND part=0').run('corrupt');
  const broken=await releaseReadiness(env,async()=>true,now);
  assert.equal(broken.r2Verified,true);assert.equal(broken.mirrorVerified,false);assert.equal(broken.catalogsMatch,false);
 }finally{DB.sql.close();RECOVERY_DB.sql.close()}
});
