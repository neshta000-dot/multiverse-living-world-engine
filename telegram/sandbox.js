// Interactive test-only adapter. Player identity is used only for authorization;
// no real profile, settings, world, or memory enter the synthetic snapshot.
import {serverSave,SANDBOX_TABLE,MODE_TABLE,SANDBOX_PARTS,SANDBOX_BACKUP,SANDBOX_BACKUP_PARTS,SANDBOX_BACKUP_ARCHIVE} from './server-save.js';
import {SANDBOX_ARCHIVE} from './archive-store.js';
import {generateWorld,compileWorld} from './worlds.js';
import {newMemory} from './memory.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {parseTextIntent,parseTextSequence,sequenceStep} from './intent.js';
const back=[['0. Главное меню','menu']];
const nav=[['Состояние полигона','sandbox_view'],...back];
const conversationHelp='Диалоги: «Говорю ИМЯ: обещаю поговорить позже», «Говорю ИМЯ: продолжим разговор», «Говорю ИМЯ: давай встретимся здесь через пять минут», «Говорю ИМЯ: о чём мы договорились?», «Говорю ИМЯ: я пришёл на встречу» или «Говорю ИМЯ: отменяю встречу». Можно спросить «ты мне доверяешь?», сказать «не буду выполнять обещание», «прости за нарушенное обещание» или «давай помиримся».\n\nОтношения: «давай дружить», «мы друзья?», «давай встречаться», «согласен на романтические отношения», «не хочу романтических отношений», «не хочу дружить», «готов обсуждать отношения». Учебному персонажу 25 лет (это не возраст пользователя).\n\nО личности NPC: «расскажи о себе», «что для тебя важно?», «какие у тебя привычки?», «какая у тебя цель?», «как ты изменился?». NPC вправе отказать; используй имя доступного собеседника.';
const banner='🧪 ИГРОВОЙ ПОЛИГОН · Искусственный персонаж\n\n';
const notice='Личная история не запускается. Не вводи личные данные. Тестовые ходы сохраняются отдельно в D1. /test — без ИИ. /test_ai — добровольная проверка ИИ на текущем учебном ходе: Workers AI получает только факты искусственного мира, варианты фраз, категории текущего и до трёх прошлых обращений к этому NPC, его разрешённые прошлые реплики и открытые условия сцены; твой текст и личная анкета не передаются. /test_prose — диагностический литературный черновик ИИ с модельной проверкой (не канон). /test_story — единая сцена с разрешёнными формулировками и репликами ИИ, без отдельного черновика и технического отчёта.';
async function key(id,session){
 const x=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sandbox-v1:'+id+':'+session))),b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
 return 'test-'+[x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-');
}
export async function sandboxTextMode(db,id,session,request,close=false){
 const store=serverSave(db,{owner:{id,session}}),sid=await key(id,session);
 await store.init();
 if(close){if(Number.isSafeInteger(request)&&request>=0)await store.setTextMode(sid,false,request);return false}
 const mode=await store.textMode(sid);
 return [1,2].includes(mode?.enabled);
}
const fixture=()=>({storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))});
export async function deleteSandboxAndPlayer(db,id,session,rev){
 await serverSave(db,{owner:{id,session}}).init();
 // Same transaction: if the player revision has changed, delete neither.
 const testId=await key(id,session);
 const result=await db.batch([
  ...[SANDBOX_BACKUP,SANDBOX_BACKUP_PARTS,SANDBOX_BACKUP_ARCHIVE].map(table=>db.prepare('DELETE FROM '+table+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(testId,id,rev,session)),
  db.prepare('DELETE FROM '+SANDBOX_ARCHIVE+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(await key(id,session),id,rev,session),
  db.prepare('DELETE FROM '+SANDBOX_PARTS+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(await key(id,session),id,rev,session),
  db.prepare('DELETE FROM '+MODE_TABLE+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(await key(id,session),id,rev,session),
  db.prepare('DELETE FROM '+SANDBOX_TABLE+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(await key(id,session),id,rev,session),
  db.prepare("DELETE FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?").bind(id,rev,session)
 ]);
 return result.at(-1);
}
export async function interactiveSandbox({db,id,session,action,raw,request,display,ai}){
 const store=serverSave(db,{owner:{id,session}}),sid=await key(id,session);
 await store.init();
 const meta=await store.inspect(sid,{forGameplay:true});
 const absent=!meta||meta.deleted;
 const text=(s,b=nav)=>display(banner+s,b);
 const start=()=>text(notice+'\n\nПосле подтверждения будет создан только учебный мир.\nДействия: /test осматриваюсь, /test жду 5 минут, /test исследую окрестности.',[['Подтвердить создание теста','sandbox_start:'+(meta?.revision??-1)],...back]);
 if(absent){
  if(action.startsWith('sandbox_start:')&&Number(action.slice(14))===(meta?.revision??-1)){
   if(!Number.isSafeInteger(request)||request<0)return text('Некорректный запрос.');
   if(!await store.create(sid,fixture(),request))return text('Запрос устарел. Открой /sandbox.');
   return text('Учебный мир создан и сохранён. Игровое время: День 1 00:00. Учебный персонаж: 25 лет.\nНачни с /test осматриваюсь.\n'+notice);
  }
  if(action==='sandbox_view')return start();
  return text('Нет активного полигона. Открой /sandbox и подтверди создание.');
 }
 const mode=await store.textMode(sid);
 const modeButtons=[1,2].includes(mode?.enabled)?[['Выйти из свободного ввода','sandbox_text_exit']]:[['Свободное управление текстом','sandbox_text_enter:'+meta.revision],['Свободное управление с ИИ','sandbox_ai_offer:'+meta.revision]];
 const helpButton=['Справка полигона','sandbox_help'];
 const buttons=[...modeButtons,...(meta.backup?[['Восстановить предыдущий ход','sandbox_restore_offer:'+meta.revision]]:[]),...(meta.disaster?[['Аварийное восстановление','sandbox_disaster_offer:'+meta.revision]]:[]),['Проверить целостность полигона','sandbox_audit'],['Удалить тестовый прогресс','sandbox_erase_offer:'+meta.revision],['Последняя сцена','sandbox_scene'],helpButton,...nav];
 if(action==='sandbox_text_exit'){
  if(Number.isSafeInteger(request)&&request>=0)await store.setTextMode(sid,false,request);
  return text('Свободный ввод выключен. Учебный мир сохранён.',nav);
 }
 const aiMode=/^sandbox_ai_(offer|enter):(\d+)$/.exec(action);
 if(aiMode){
  if(!meta.readable||Number(aiMode[2])!==meta.revision||!Number.isSafeInteger(request)||request<=meta.request)return text('Предложение устарело. Открой /sandbox.',nav);
  if(aiMode[1]==='offer')return text('Включить ИИ-повествование для обычного текста в искусственном мире? Workers AI будет получать только открытые факты движка, разрешённые формулировки, категории обращений к NPC и допустимый контекст прошлых диалогов. Исходные слова, анкета и скрытая память не передаются. Режим действует до выхода или перехода в меню; при сбое используется резервное повествование.',[['Подтвердить свободный ввод с ИИ','sandbox_ai_enter:'+meta.revision],...nav]);
  if(!await store.setTextMode(sid,2,request,meta.revision))return text('Режим не включён: открой /sandbox из главного меню.',nav);
  return text('Свободный ввод с ИИ включён.\n\nПиши действия или диалоги обычным текстом. Например: «Осматриваюсь, затем жду пять минут». Для разговора: «Говорю ИМЯ: расскажи о себе».\n\nПри сбое доступно резервное повествование. Только искусственный персонаж; не вводи личные данные.',[['Выйти из свободного ввода','sandbox_text_exit'],helpButton,...nav]);
 }
 if(action.startsWith('sandbox_text_enter:')){
  if(!meta.readable||Number(action.slice(19))!==meta.revision||!Number.isSafeInteger(request)||request<=meta.request||!await store.setTextMode(sid,true,request,meta.revision))return text('Режим не включён: открой /sandbox из главного меню.',nav);
  return text('Свободный ввод включён (без ИИ).\n\nПиши обычным текстом: «Осматриваю окрестности», «Жду пять минут», «Куда могу пойти?». Для разговора: «Говорю ИМЯ: расскажи о себе».\n\nТолько искусственный персонаж; не вводи личные данные.',[['Выйти из свободного ввода','sandbox_text_exit'],helpButton,...nav]);
 }
 if(action==='sandbox_audit'){
  const audit=await store.inspect(sid);
  return text(audit?.readable?'✅ Полное сохранение и архив прочитаны и проверены.':'Полное сохранение повреждено. '+(audit?.disaster?'Доступна проверенная независимая копия.':'Копия недоступна.'),[...(audit?.disaster?[['Аварийное восстановление','sandbox_disaster_offer:'+audit.revision]]:[]),...nav]);
 }
 const emergency=/^sandbox_disaster_(offer|restore):(\d+)$/.exec(action);
 if(emergency){
  if(Number(emergency[2])!==meta.revision||!Number.isSafeInteger(request)||request<=meta.request)return text('Запрос устарел.',nav);
  if(emergency[1]==='offer'){
   const audit=await store.inspect(sid);
   if(!audit?.disaster)return text('Проверенная аварийная копия недоступна или полное сохранение исправно.',nav);
   return text('Восстановить последнее подтверждённое состояние искусственного мира из отдельной копии? Предыдущий повреждённый снимок будет заменён. Личная история не затрагивается.',[['Подтвердить аварийное восстановление','sandbox_disaster_restore:'+meta.revision],...nav]);
  }
  try{const r=await store.recoverDisaster(sid,{revision:meta.revision,request,confirmed:true});return text(r.status==='restored'?'✅ Независимый снимок восстановлен. Открой /sandbox.':'Копия не восстановлена.',nav)}catch{return text('Независимая копия не прошла проверку. Состояние не изменено.',nav)}
 }
 const matched=/^sandbox_(restore_offer|restore|erase_offer|erase):(\d+)$/.exec(action);
 if(matched){
  const [,kind,rev]=matched;
  if(Number(rev)!==meta.revision)return text('Кнопка устарела. Открой /sandbox.');
  if(kind==='restore_offer'&&meta.backup)return text('Откатить только тестовый мир к предыдущему проверенному снимку? Последний сохранённый запрос будет отменён (если это цепочка, все её шаги). Последний ход будет потерян.',[['Подтвердить откат','sandbox_restore:'+rev],...nav]);
  if(kind==='erase_offer')return text('Удалить учебный мир, его память и резервный снимок? Личная анкета останется.',[['Подтвердить удаление теста','sandbox_erase:'+rev],...nav]);
  if(!Number.isSafeInteger(request)||request<=meta.request)return text('Запрос устарел. Открой /sandbox.');
  if(kind==='restore'&&meta.backup){
   try{
    const r=await store.recover(sid,{revision:Number(rev),request,confirmed:true});
    return text(r.status==='restored'?'✅ Предыдущий проверенный снимок восстановлен. Открой /sandbox.':'Запрос не выполнен. Открой /sandbox.');
   }catch{return text('Не удалось завершить восстановление. Открой /sandbox, чтобы проверить текущее состояние.',nav)}
  }
  if(kind==='erase'){return text(await store.erase(sid,Number(rev),request)?'Тестовый мир и его копия удалены. Личная анкета не изменена.':'Запрос не выполнен.',nav)}
 }
 if(!meta.readable)return text('Снимок повреждён. Ходы заблокированы. '+(meta.disaster?'Доступно аварийное восстановление.':meta.backup?'Доступно восстановление проверенной копии.':'Проверенная копия недоступна.'),buttons);
 const saved=meta.snapshot,v=simulateTurn(saved.state,{kind:'menu'}).view;
 const items=v.economy?.inventory.map(i=>i.name+' ×'+i.quantity).join(', ')||'Пусто';
 const quests=v.storylines?.map(q=>q.title+' — '+q.status).join('\n')||'Нет известных заданий';
 const ordinary=action==='sandbox_turn_text';
 const choice=v.decision?'\n\n'+v.decision.text+'\n'+v.decision.options.map((o,i)=>'• '+(ordinary?(i+1)+'. ':'/test ')+o.text).join('\n'):'';
 if(action==='sandbox_help')return text('УПРАВЛЕНИЕ\nОсматривайся, жди, исследуй, спрашивай о маршрутах и инвентаре. До трёх явных действий можно связать «затем» или «потом»; цепочка останавливается при выборе, изменении условий или после разговора. /menu отключает свободный ввод.\n\n'+conversationHelp+'\n\nРЕЖИМЫ И БЕЗОПАСНОСТЬ\n'+notice,[...modeButtons,...nav]);
 if(action==='sandbox_scene')return text(saved.response?'Последняя сохранённая сцена:\n\n'+saved.response:'Сохранённых сцен пока нет.',[...modeButtons,...nav]);
 if(action==='sandbox_view')return text('Учебный мир: '+v.world.name+'\nУчебный персонаж: 25 лет.\n'+v.location+' · '+v.time+'\nХод: '+saved.state.simulation.turn+' · Ревизия: '+saved.revision+'\nСредства: '+v.economy.cash+' '+v.economy.currency+'\nИнвентарь: '+items+'\nЗадания: '+quests+'\n\nСвободный ввод: '+(mode?.enabled===2?'С ИИ':mode?.enabled===1?'Без ИИ':'Выключен')+'\nЛичная история не запущена.'+choice,buttons);
 if(!['sandbox_turn','sandbox_turn_ai','sandbox_turn_prose','sandbox_turn_story','sandbox_turn_text'].includes(action))return text('Открой /sandbox.',buttons);
 if(!Number.isSafeInteger(request)||request<0||request<saved.request)return text('Запрос устарел. Открой /sandbox.',buttons);
 if(ordinary&&(![1,2].includes(mode?.enabled)||request<=mode.request))return text('Свободный ввод выключен или запрос устарел.',nav);
 if(request===saved.request)return text(saved.response||'Запрос уже обработан.',buttons);
 const input=ordinary?(parseTextSequence(raw)??parseTextIntent(saved.state,raw)):action==='sandbox_turn_story'?parseTextIntent(saved.state,raw):parseFreeAction(saved.state,raw);
 if(input.kind==='query'){
  const routes=v.geography?.routes.map(r=>r.destination+' — '+r.modes.filter(m=>m.minutes!==null).map(m=>m.name+' ('+m.minutes+' мин)').join(', ')).join('\n')||'Нет известных маршрутов';
  const markets=v.economy.markets.map(m=>m.name+': '+m.offers.map(o=>o.name+' ×'+o.stock+' (покупка '+o.buy+', продажа '+o.sell+')').join('; ')).join('\n')||'Нет доступных торговцев';
  const views={routes:'Известные маршруты (доступ проверяется перед движением):\n'+routes,markets:'Местные предложения:\n'+markets,skills:'Освоенные техники: '+(v.progression?.known.join(', ')||'Нет'),inventory:'Средства: '+v.economy.cash+' '+v.economy.currency+'\nИнвентарь: '+items,location:v.location+' · '+v.time,quests:'Задания: '+quests,status:v.location+' · '+v.time+'\nХод: '+saved.state.simulation.turn+'\nСредства: '+v.economy.cash+' '+v.economy.currency+'\nИнвентарь: '+items+'\nЗадания: '+quests};
  return text(views[input.query]+choice+'\n\nИгровое время не изменилось.',buttons);
 }
 if(input.kind==='clarify')return text(input.reason+choice,buttons);
 // Validate the action before calling the atomic write. Database errors propagate
 // to the Worker for retry; don't falsely report success on an uncertain write.
 const first=input.kind==='sequence'?sequenceStep(saved.state,input.steps[0]):input;
 if(first.kind==='clarify')return text(first.reason+choice,buttons);
 try{simulateTurn(saved.state,first,{npcVariant:0})}catch{return text('Действие недоступно по правилам учебного мира. Состояние не изменено.',buttons)}
 const r=await store.commit(sid,saved.revision,request,input,{useAI:ordinary?mode.enabled===2:action!=='sandbox_turn',ai,literary:action==='sandbox_turn_prose',clean:ordinary||action==='sandbox_turn_story',modeRequest:ordinary?mode.request:null,modeType:ordinary?mode.enabled:1});
 if(r.status==='capacity')return text('Достигнут текущий технический предел размера тестового сохранения. Ход не выполнен, все прежние события сохранены. Не удаляй полигон для продолжения.',buttons);
 if(r.status==='unchanged'&&r.response)return text(r.response+choice,buttons);
 if(r.status==='committed'||r.status==='duplicate')return text(r.response+'\n\n✅ Тестовый ход сохранён. Личная история не запущена.',ordinary?[['Выйти из свободного ввода','sandbox_text_exit'],...nav]:nav);
 return text('Ход не записан. Открой /sandbox и уточни действие.',nav);
}
