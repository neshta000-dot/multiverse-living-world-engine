// Interactive test-only adapter. Player identity is used only for authorization;
// no real profile, settings, world, or memory enter the synthetic snapshot.
import {serverSave,SANDBOX_TABLE} from './server-save.js';
import {generateWorld,compileWorld} from './worlds.js';
import {newMemory} from './memory.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
const back=[['0. Главное меню','menu']];
const nav=[['Состояние полигона','sandbox_view'],...back];
const banner='🧪 ИГРОВОЙ ПОЛИГОН · Искусственный персонаж\n\n';
const notice='Личная история не запускается. Не вводи личные данные. Тестовые ходы сохраняются отдельно в D1. /test — без ИИ. /test_ai — добровольная проверка ИИ на текущем учебном ходе: Workers AI получает только факты искусственного мира, варианты фраз, категории текущего и до трёх прошлых обращений к этому NPC, его разрешённые прошлые реплики и открытые условия сцены; твой текст и личная анкета не передаются. /test_prose — диагностический литературный черновик ИИ с модельной проверкой (не канон). /test_story — единая сцена с разрешёнными формулировками и репликами ИИ, без отдельного черновика и технического отчёта.';
async function key(id,session){
 const x=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sandbox-v1:'+id+':'+session))),b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
 return 'test-'+[x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-');
}
const fixture=()=>({storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))});
export async function deleteSandboxAndPlayer(db,id,session,rev){
 await serverSave(db,{owner:{id,session}}).init();
 // Same transaction: if the player revision has changed, delete neither.
 const result=await db.batch([
  db.prepare('DELETE FROM '+SANDBOX_TABLE+" WHERE test_id=? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?)").bind(await key(id,session),id,rev,session),
  db.prepare("DELETE FROM mlw_players_v1 WHERE telegram_id=? AND rev=? AND json_extract(state,'$.session')=?").bind(id,rev,session)
 ]);
 return result[1];
}
export async function interactiveSandbox({db,id,session,action,raw,request,display,ai}){
 const store=serverSave(db,{owner:{id,session}}),sid=await key(id,session);
 await store.init();
 const meta=await store.inspect(sid);
 const absent=!meta||meta.deleted;
 const text=(s,b=nav)=>display(banner+s,b);
 const start=()=>text(notice+'\n\nПосле подтверждения будет создан только учебный мир.\nДействия: /test осматриваюсь, /test жду 5 минут, /test исследую окрестности.',[['Подтвердить создание теста','sandbox_start:'+(meta?.revision??-1)],...back]);
 if(absent){
  if(action.startsWith('sandbox_start:')&&Number(action.slice(14))===(meta?.revision??-1)){
   if(!Number.isSafeInteger(request)||request<0)return text('Некорректный запрос.');
   if(!await store.create(sid,fixture(),request))return text('Запрос устарел. Открой /sandbox.');
   return text('Учебный мир создан и сохранён. Игровое время: День 1 00:00.\nНачни с /test осматриваюсь.\n'+notice);
  }
  if(action==='sandbox_view')return start();
  return text('Нет активного полигона. Открой /sandbox и подтверди создание.');
 }
 const buttons=[...(meta.backup?[['Восстановить предыдущий ход','sandbox_restore_offer:'+meta.revision]]:[]),['Удалить тестовый прогресс','sandbox_erase_offer:'+meta.revision],...nav];
 const matched=/^sandbox_(restore_offer|restore|erase_offer|erase):(\d+)$/.exec(action);
 if(matched){
  const [,kind,rev]=matched;
  if(Number(rev)!==meta.revision)return text('Кнопка устарела. Открой /sandbox.');
  if(kind==='restore_offer'&&meta.backup)return text('Откатить только тестовый мир к предыдущему проверенному снимку? Последний ход будет потерян.',[['Подтвердить откат','sandbox_restore:'+rev],...nav]);
  if(kind==='erase_offer')return text('Удалить учебный мир, его память и резервный снимок? Личная анкета останется.',[['Подтвердить удаление теста','sandbox_erase:'+rev],...nav]);
  if(!Number.isSafeInteger(request)||request<=meta.request)return text('Запрос устарел. Открой /sandbox.');
  if(kind==='restore'&&meta.backup){
   const r=await store.recover(sid,{revision:Number(rev),request,confirmed:true});
   return text(r.status==='restored'?'✅ Предыдущий проверенный снимок восстановлен. Открой /sandbox.':'Запрос не выполнен. Открой /sandbox.');
  }
  if(kind==='erase')return text(await store.erase(sid,Number(rev),request)?'Тестовый мир и его копия удалены. Личная анкета не изменена.':'Запрос не выполнен.',nav);
 }
 if(!meta.readable)return text('Снимок повреждён. Ходы заблокированы. '+(meta.backup?'Доступно восстановление проверенной копии.':'Проверенная копия недоступна.'),buttons);
 const saved=await store.read(sid),v=simulateTurn(saved.state,{kind:'menu'}).view;
 const items=v.economy?.inventory.map(i=>i.name+' ×'+i.quantity).join(', ')||'Пусто';
 const quests=v.storylines?.map(q=>q.title+' — '+q.status).join('\n')||'Нет известных заданий';
 const choice=v.decision?'\n\n'+v.decision.text+'\n'+v.decision.options.map(o=>'• /test '+o.text).join('\n'):'';
 if(action==='sandbox_view')return text('Учебный мир: '+v.world.name+'\n'+v.location+' · '+v.time+'\nХод: '+saved.state.simulation.turn+' · Ревизия: '+saved.revision+'\nСредства: '+v.economy.cash+' '+v.economy.currency+'\nИнвентарь: '+items+'\nЗадания: '+quests+(saved.response?'\n\nПоследняя сохранённая сцена:\n'+saved.response:'')+'\n\nСвободные действия: /test осматриваюсь, /test жду 5 минут, /test исследую окрестности. ИИ: /test_ai осматриваюсь. Черновик: /test_prose осматриваюсь. Игровая сцена: /test_story осматриваюсь.\n'+notice+choice,buttons);
 if(!['sandbox_turn','sandbox_turn_ai','sandbox_turn_prose','sandbox_turn_story'].includes(action))return text('Открой /sandbox.',buttons);
 if(!Number.isSafeInteger(request)||request<0||request<saved.request)return text('Запрос устарел. Открой /sandbox.',buttons);
 if(request===saved.request)return text(saved.response||'Запрос уже обработан.',buttons);
 const input=parseFreeAction(saved.state,raw);
 if(input.kind==='clarify')return text(input.reason+choice,buttons);
 // Validate the action before calling the atomic write. Database errors propagate
 // to the Worker for retry; don't falsely report success on an uncertain write.
 try{simulateTurn(saved.state,input,{npcVariant:0})}catch{return text('Действие недоступно по правилам учебного мира. Состояние не изменено.',buttons)}
 const r=await store.commit(sid,saved.revision,request,input,{useAI:action!=='sandbox_turn',ai,literary:action==='sandbox_turn_prose',clean:action==='sandbox_turn_story'});
 if(r.status==='committed'||r.status==='duplicate')return text(r.response+'\n\n✅ Тестовый ход сохранён. Личная история не запущена.',nav);
 return text('Ход не записан. Открой /sandbox и уточни действие.',nav);
}
