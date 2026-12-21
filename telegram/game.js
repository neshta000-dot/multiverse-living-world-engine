import {releaseReadiness,readinessText} from './release-readiness.js';
import {buildPortableBackup} from './portable-backup.js';
import {independentMirrorCatalog,independentRecoveryDiagnostics} from './independent-backup.js';
import {backupHealth,separateRecoveryDiagnostics} from './backup-health.js';
import {externalRecoveryDiagnostics,versionedRecoveryDiagnostics,automaticVersionCatalog} from './external-backup.js';
import {interactiveSandbox,deleteSandboxAndPlayer,sandboxTextMode} from './sandbox.js';
import {serverSaveDiagnostics,largeSaveDiagnostics,archiveDiagnostics,selectiveMemoryDiagnostics,resilienceDiagnostics} from './server-save-diagnostics.js';
import {integrationDiagnostics} from './integration-diagnostics.js';
import {worldDiagnostics} from './world-diagnostics.js';
import {generateWorld,worldPreview} from './worlds.js';
import {storylineDiagnostics} from './storyline-diagnostics.js';
import {geographyDiagnostics} from './geography-diagnostics.js';
import {politicsDiagnostics} from './politics-diagnostics.js';
import {economyDiagnostics} from './economy-diagnostics.js';
import {researchDiagnostics} from './research-diagnostics.js';
import {developmentDiagnostics} from './progression-diagnostics.js';
import {combatDiagnostics} from './combat-diagnostics.js';
import {socialDiagnostics} from './social-diagnostics.js';
import {psychologyDiagnostics} from './psychology-diagnostics.js';
import {livingDiagnostics} from './living-world.js';
import {dynamicDiagnostics,proseFailureText} from './dynamic.js';
import {narrativeDiagnostics} from './narrative.js';
import {aiFailureText} from './ai-json.js';
import {runDiagnostics,diagnosticFixture,coordinateTurn} from './simulation.js';
import {preflight,sheet,reviewInput,reviewLabels,advisoryAI} from './preflight.js';
// Telegram onboarding and persistent player drafts. No narrative generation in this stage.
import {newMemory,memoryFor,indexProfile,publicMemory,markCheckpoint,exportDraft} from './memory.js';
import bundledStable from './stable-bundle.js';
import {RELEASE,migrationDecision,migratePlayer,validVersion,compareVersions} from './release-policy.js';
export const VERSION='V'+RELEASE.version;
const REPO='https://github.com/neshta000-dot/multiverse-living-world-engine';
const RAW='https://raw.githubusercontent.com/neshta000-dot/multiverse-living-world-engine/main/';
const API='https://api.github.com/repos/neshta000-dot/multiverse-living-world-engine/contents/';
const ENGINE_HASH=RELEASE.engineHash;
const CONFIG_HASH=RELEASE.configHash;
const RELEASE_PATH='releases/v'+RELEASE.version+'/';
const SECTION=[
 ['Личность','Имя | возраст (18+) | пол, раса, внешность, голос, характер, привычки. Первые два поля обязательны. Для оригинального мира укажи отдельно «Раса: …».'],
 ['Мир и появление','Мир | эпоха, таймлайн, дата, место, способ появления и роль. Название мира обязательно. По желанию отдельными строками: Энергия мира: …; Законы мира: …'],
 ['Биография','Семья, клан, организация, статус, образование, профессия, предыстория и секреты.'],
 ['Способности','Стартовые силы и ограничения — свободный текст или отдельные строки: Способности: …; Энергия: …; Происхождение: …; Потенциал: …; Ограничения: …; Снаряжение: …; Инвентарь: …; Сила: …; Скорость: …; Переходы между мирами: нет/да. Неуказанное не назначается.'],
 ['Знания и память','Память прошлой жизни, знание канона, языки, знания и навыки.'],
 ['Отношения','Начальные знакомства, желаемые встречи, союзники и соперники. Взаимность не гарантирована.'],
 ['Личная система','Привилегии, задания, награды, магазин, связь с администратором.'],
 ['Цели и стиль','Главная цель, жанр, атмосфера, стиль повествования, длина, язык, ограничения содержания и дополнительные детали.']
];
const MENU=[['✨ Новая реинкарнация','new'],['🌐 Каталог миров','catalog'],['🔒 Продолжить историю','continue'],['🗄 Архив','archive'],['⚙️ Настройки','settings'],['👁 Администратор мультивселенной','admin'],['📖 Руководство','help']];
const PREFERENCES={language:'Язык',style:'Стиль повествования',answer_length:'Длина ответа',content_limits:'Ограничения содержания',genre:'Жанр',atmosphere:'Атмосфера',illustrations:'Иллюстрации',notification_preferences:'Уведомления',interface_preferences:'Интерфейс',reincarnation_preferences:'Предпочтения реинкарнации'};
const COMMANDS='status profile skills inventory equipment relations world location time timeline npc quests journal recap skip pause continue save quicksave load saves checkpoint export archive memory menu settings help admin consistency correct restart ooc style rules new update version changelog rollback channel update-settings update-status backup migrate compatibility releases repository'.split(' ');
const BACK=[['0. Главное меню','menu']];
// Runtime-only owner configuration; absent or malformed configuration denies access.
const isAdmin=(env,id)=>typeof env.MLW_ADMIN_CHAT_ID==='string'&&/^[1-9][0-9]{0,15}$/.test(env.MLW_ADMIN_CHAT_ID)&&env.MLW_ADMIN_CHAT_ID===id;
const isAdminAction=(a)=>a==='admin'||a==='diagnostics'||a.startsWith('diagnostics_');
const PRIVACY='🔐 Хранение игровых данных\n\nДля продолжения необходимо согласие игрока 18+. Сервер Cloudflare D1 хранит идентификатор Telegram, анкету, настройки, долговременную игровую память и сохранения, отдельно для каждого игрока. По отдельному разрешению два раздела анкеты (мир и способности) могут проверяться Workers AI; в будущих игровых сценах текст также будет обрабатываться Workers AI. Владелец сервера технически имеет доступ к базе. Telegram и Cloudflare обрабатывают данные по своим условиям. Не вводи реальные персональные данные, пароли или токены. Мы не отправляем сохранения в GitHub и не собираем игровую аналитику. /export — скачать данные; /delete_data — отозвать согласие и удалить активные записи. Уведомления о релизах вне чата выключены по умолчанию; их можно включить или выключить в разделе обновлений. Перед миграцией сохраняется полная копия игровых данных. Копии в Telegram и резервные копии провайдеров могут сохраняться по их правилам. Полигон /sandbox после отдельного подтверждения хранит искусственное состояние и предыдущую копию отдельно; в нём нельзя вводить личные данные. /test работает без ИИ; /test_ai, /test_prose и /test_story отдельно разрешают обработку фактов искусственного мира, категорий текущего и до трёх прошлых обращений к этому NPC, разрешённых прошлых реплик NPC и открытых условий сцены Workers AI для данного хода, без передачи исходных слов и анкеты. Свободное управление обычным текстом включается отдельно в полигоне, без ИИ по умолчанию. После отдельного явного подтверждения режима с ИИ передаются только открытые факты искусственного мира и разрешённый контекст, как в /test_story, до выхода из режима; исходный текст не передаётся. Выход в меню отключает режим. Удаление полигона стирает состояние и копию, оставляя только техническую отметку против повторной доставки. /delete_data удаляет и эту отметку. Без согласия данные игры не сохраняются.';
const CREATE='CREATE TABLE IF NOT EXISTS mlw_players_v1 (telegram_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL)';
const fresh=()=>({schema:1,session:crypto.randomUUID().slice(0,12),engine:VERSION,consentAt:new Date().toISOString(),screen:'menu',section:0,profile:Array(8).fill(null),confirmed:false,settings:{language:'Русский'},updateMode:'auto',sourceConsent:false,saves:[],lastUpdate:null,releaseNotifications:false,migrationBackups:[],memory:newMemory()});
async function hexHash(buf){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('')}
const SOURCE_FILES={'channels/stable.json':'манифест Stable',[RELEASE_PATH+'engine.md']:'правила',[RELEASE_PATH+'config.json']:'конфигурация'};
class SourceError extends Error {}
class UnavailableError extends SourceError {}
async function readRemote(path){
 if(!Object.hasOwn(SOURCE_FILES,path))throw new SourceError('неразрешённый файл');
 const errors=[];
 for(const [name,url,accept] of [['Raw',RAW+path,'*/*'],['API',API+path+'?ref=main','application/vnd.github.raw+json']]){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4000);
  try{
   const res=await fetch(url,{redirect:'error',signal:controller.signal,headers:{'Accept':accept,'User-Agent':'MultiverseLivingWorld-Telegram/'+RELEASE.version}});
   if(!res.ok){errors.push(name+' HTTP '+res.status);continue;}
   const b=await res.arrayBuffer();
   if(b.byteLength>250000)throw new SourceError('слишком большой файл: '+SOURCE_FILES[path]);
   return b;
  }catch(e){
   if(e instanceof SourceError)throw e;
   errors.push(name+(controller.signal.aborted?' тайм-аут':' ошибка соединения'));
  }finally{clearTimeout(timer);}
 }
 throw new UnavailableError(SOURCE_FILES[path]+': '+errors.join('; '));
}
const manifestValid=m=>m.engine_id==='multiverse-living-world-engine'&&m.channel==='stable'&&validVersion(m.version);
const installedManifestValid=m=>manifestValid(m)&&m.version===RELEASE.version&&m.package===RELEASE_PATH+'engine.md'&&m.config===RELEASE_PATH+'config.json'&&m.sha256===ENGINE_HASH&&m.config_sha256===CONFIG_HASH&&m.core_lock===true;
async function verifyBytes(rules,config){
 if(await hexHash(rules)!==ENGINE_HASH||await hexHash(config)!==CONFIG_HASH)return 'Ошибка целостности пакета. Версия не изменена.';
 const cfg=JSON.parse(new TextDecoder().decode(config));
 if(cfg.modules.length!==RELEASE.modules||cfg.modules.reduce((n,x)=>n+Object.keys(x.parameters).length,0)!==RELEASE.parameters)return 'Конфликт конфигурации. Версия не изменена.';
 return null;
}
const unpack=(bundle,key)=>Uint8Array.from(atob(bundle[key]),c=>c.charCodeAt(0));
const unpackJSON=(bundle,key)=>JSON.parse(new TextDecoder().decode(unpack(bundle,key)));
export async function installedStableStatus(bundle=bundledStable){
 try{
  const m=unpackJSON(bundle,'manifest'), c=unpackJSON(bundle,'channel');
  if(!installedManifestValid(m)||!manifestValid(c)||(c.version===VERSION.slice(1)&&!installedManifestValid(c)))return 'Конфликт встроенного манифеста. Версия не изменена.';
  const error=await verifyBytes(unpack(bundle,'rules'),unpack(bundle,'config'));if(error)return error;
  const newer=c.version!==VERSION.slice(1)?'\nНа момент сборки в Stable: V'+c.version+'. Переход требует поддержки адаптера.':'';
  return VERSION+' · Stable — целостность установленного пакета проверена.'+newer+'\nПроверка более новых версий через GitHub сейчас недоступна.';
 }catch{return 'Не удалось проверить встроенный пакет. Версия не изменена.';}
}
export async function stableStatus(){
 try{
  const m=JSON.parse(new TextDecoder().decode(await readRemote('channels/stable.json')));
  if(!manifestValid(m))return 'Манифест Stable не прошёл проверку. Версия не изменена.';
  if(m.version!==RELEASE.version)return 'Stable: V'+m.version+'. Переход пока не поддержан Telegram-адаптером. Текущая версия сохранена.';
  if(!installedManifestValid(m))return 'Конфликт манифеста. Версия не изменена.';
  const [rules,config]=await Promise.all([readRemote(m.package),readRemote(m.config)]);
  const error=await verifyBytes(rules,config);if(error)return error;
  return VERSION+' · Stable — актуальная версия, целостность проверена.';
 }catch(e){
  if(e instanceof UnavailableError)return installedStableStatus();
  return e instanceof SourceError?'Не удалось безопасно прочитать Stable. Версия не изменена.':'Не удалось обработать файлы Stable. Сохраняется '+VERSION+'.';
 }
}
const buildChannel=unpackJSON(bundledStable,'channel');
async function verifiedInstalled(){
 try{return installedManifestValid(unpackJSON(bundledStable,'manifest'))&&!await verifyBytes(unpack(bundledStable,'rules'),unpack(bundledStable,'config'));}catch{return false}
}
async function buildStatus(){
 if(!await verifiedInstalled())return 'Ошибка целостности установленного пакета. Версия не изменена.';
 return VERSION+' · Stable — установленный пакет проверен.\nStable на момент сборки: V'+buildChannel.version+(buildChannel.version!==RELEASE.version?' · адаптация ещё не готова.':'.');
}
const header=(title)=>'🌌 MULTIVERSE LIVING WORLD\n'+VERSION+'\n━━━━━━━━━━━━━━━━━━━━━━\n'+title+'\n\n';
const clean=(s)=>String(s??'').trim();
function profileInfo(s){
 const [name,age]=clean(s.profile[0]).split('|').map(x=>x.trim());
 const world=clean(s.profile[1]).split(/\n|\|/)[0].trim();
 return {name:name||'',age:age||'',world};
}
function validSection(i,v){
 if(i===0){const [name,age]=v.split('|').map(x=>x.trim());return !!name&&name.length<=100&&/^\d{1,3}$/.test(age||'')&&Number(age)>=18;}
 if(i===1)return !!v.split(/\n|\|/)[0].trim()&&v.split(/\n|\|/)[0].trim().length<=150;
 return true;
}
function review(s){return SECTION.map(([name],i)=>(i+1)+'. '+name+'\n'+(s.profile[i]||'Не указано')).join('\n\n')}
function routeButton(name,data,rev){return [{text:name,callback_data:data+'~'+rev}]}
async function get(db,id){
 const row=await db.prepare('SELECT rev, state FROM mlw_players_v1 WHERE telegram_id=?').bind(id).first();
 return row?{rev:Number(row.rev),s:JSON.parse(row.state)}:null;
}
async function persist(db,id,row,s){
 if(new TextEncoder().encode(JSON.stringify(s)).length>1200000)return null;
 const r=await db.prepare('UPDATE mlw_players_v1 SET rev=rev+1,state=? WHERE telegram_id=? AND rev=?').bind(JSON.stringify(s),id,row.rev).run();
 return r.meta.changes===1?{rev:row.rev+1,s}:null;
}
export async function onGameUpdate(env,update,telegram,{release=RELEASE,verifyPackage=verifiedInstalled}={}){
 const cb=update.callback_query,msg=cb?.message||update.message;
 if(msg?.chat?.type!=='private')return;
 const actor=cb?.from?.id??msg.from?.id;
 if(!Number.isSafeInteger(actor)||actor!==msg.chat.id)return;
 const id=String(actor),admin=isAdmin(env,id);
 const text=typeof msg.text==='string'?msg.text.trim():'';
 const [action,revision]=cb?String(cb.data||'').split('~'):['',''];
 const command=!cb&&text.startsWith('/')?text.split(/\s+/)[0].split('@')[0]:'';
 const send=async(t,buttons=[],rev=0)=>{
  // All user input is plain text; split by UTF-16-safe chunks below Telegram's limit.
  const chunks=[];let current='';
  for(const ch of t){if(current.length+ch.length>3800){chunks.push(current);current=''}current+=ch}
  if(current)chunks.push(current);
  for(let i=0;i<chunks.length;i++)await telegram(env,'sendMessage',{chat_id:actor,text:chunks[i],...(i===chunks.length-1&&buttons.length?{reply_markup:{inline_keyboard:buttons.map(([label,a])=>routeButton(label,a,rev))}}:{})});
 };
 if(cb)await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id});
 if(!cb&&!text)return;
 // Authorize before any player, sandbox, AI or diagnostic database operation.
 if(!admin&&(command==='/admin'||(cb&&isAdminAction(action))))return send('Технические функции доступны только назначенному владельцу.');
 if(command==='/version')return send(VERSION);
 if(command==='/repository')return send(REPO);
 if(command==='/changelog')return send(REPO+'/blob/main/CHANGELOG.md');
 if(command==='/channel')return send('Stable');
 if(command==='/rules')return send('🔒 Системные правила неизменяемы. '+RELEASE.modules+' модулей, '+RELEASE.parameters+' параметров, 48 официальных команд.\n'+REPO+'/blob/main/'+RELEASE_PATH+'engine.md');
 if(command==='/privacy')return send(PRIVACY);
 await env.DB.prepare(CREATE).run();
 let row=await get(env.DB,id);
 if(!row){
  if(action==='consent'){
   const initial={...fresh(),recentUpdateIds:Number.isSafeInteger(update.update_id)?[update.update_id]:[]};
   await env.DB.prepare('INSERT OR IGNORE INTO mlw_players_v1 (telegram_id,rev,state) VALUES (?,1,?)').bind(id,JSON.stringify(initial)).run();
   row=await get(env.DB,id);
   return send('Согласие принято. Для проверки правил и совместимых обновлений разреши чтение единственного публичного источника GitHub. Данные игроков туда не отправляются.',[['Разрешить проверку Stable','source_yes'],['Пока без обновлений','menu']],row.s.session+'.'+row.rev);
  }
  if(action==='decline'||command==='/delete_data')return send('Игровые данные на сервере не сохранены. Для начала используй /start.');
  if(command==='/start'||command==='/menu'||!cb)return send(PRIVACY,[['Мне 18+ · Согласен','consent'],['Отказаться','decline']]);
  return send('Сначала /start.');
 }
 const s=row.s;
 if(Number.isSafeInteger(update.update_id)&&s.recentUpdateIds?.includes(update.update_id))return;
 const display=(t,b=[])=>send(t,b,row.s.session+'.'+row.rev);
 const change=async(next)=>{
  const candidate={...next,memory:next.memory||memoryFor(row.s),recentUpdateIds:[...(row.s.recentUpdateIds||[]),...(Number.isSafeInteger(update.update_id)?[update.update_id]:[])].slice(-32)};
  if(new TextEncoder().encode(JSON.stringify(candidate)).length>1200000){await send('Лимит серверного снимка достигнут. Новые данные не записаны. Используй /export.');return false}
  const r=await persist(env.DB,id,row,candidate);
  if(!r){await send('Другой запрос уже изменил состояние. Открой /menu и повтори действие.');return false}
  row=r;return true;
 };
 const menu=async()=>{
  const p=profileInfo(row.s);
  return display(header('Главное меню')+'Между мирами пробуждается пространство вне времени.\n\nМир: '+(p.world||'Не выбран')+'\nПерсонаж: '+(p.name||'Не создан')+'\nИгровое время: Не запущено\n\n◇ РЕЖИМ ОЖИДАНИЯ ◇',admin?MENU:MENU.map(([label,route])=>route==='admin'?['👁 Администратор мультивселенной','support']:[label,route]));
 };
 const section=()=>display(header('РЕИНКАРНАЦИЯ · '+(row.s.section+1)+'/8 — '+SECTION[row.s.section][0])+SECTION[row.s.section][1]+'\n\n'+(row.s.profile[row.s.section]?'Сохранено: '+row.s.profile[row.s.section]+'\n\n':'')+'Отправь ответ одним сообщением.',[...(row.s.section>=2?[['Пропустить','skip_section']]:[]),...(row.s.section>0?[['Назад','prev_section']]:[]),...BACK]);
 const preview=()=>display(header('ПРОФИЛЬ ПЕРСОНАЖА')+review(row.s)+'\n\nПрофиль не запускает историю. Проверка совместимости — отдельный этап.',[['Проверить совместимость','compatibility'],['Подтвердить анкету','confirm_profile'],['Изменить анкету','edit_profile'],...BACK]);
 const settings=()=>display(header('НАСТРОЙКИ')+'Личные настройки. Ядро защищено CORE LOCK.',[...Object.entries(PREFERENCES).map(([k,v])=>[v,'pref:'+k]),['Обновления','update_settings'],['Системные правила','rules'],['Долговременная память','memory'],['Конфиденциальность и удаление','privacy'],...BACK]);
 const archive=()=>display(header('АРХИВ')+(row.s.saves.length?row.s.saves.map((v,i)=>(i+1)+'. '+v.at+' · '+(profileInfo(v).name||'Анкета')).join('\n'):'Нет сохранений.')+'\nНовые снимки содержат анкету, настройки и память. Старые снимки могут содержать только анкету.\nКопии перед обновлениями: '+(row.s.migrationBackups?.length||0)+'/5.',[['Создать сохранение','save'],...(row.s.migrationBackups?.length?[['Удалить старейшую резервную копию','prune_backup']]:[]),...row.s.saves.map((v,i)=>['Загрузить №'+(i+1),'load:'+i]),['Экспортировать данные','export'],...BACK]);
 const modes={auto:'Автоматический',semi:'Полуавтоматический',manual:'Ручной'};
 const updates=()=>display(header('ОБНОВЛЕНИЯ')+'Канал: Stable\nВерсия игрока: '+row.s.engine+'\nИсточник GitHub: '+(row.s.sourceConsent?'✅ Разрешён':'🔒 Не разрешён')+'\nStable при сборке: V'+buildChannel.version+'\nРежим: '+(modes[row.s.updateMode]||modes.auto)+'\nУведомления: '+(row.s.releaseNotifications?'Включены':'Выключены')+'\n'+(row.s.lastUpdate||'Проверка не проводилась')+'\nСовместимые версии — по выбранному режиму. MAJOR и обязательные миграции — только после подтверждения. Перед переносом создаётся резервная копия.',[...(!row.s.sourceConsent?[['Разрешить источник GitHub','source_yes']]:[]),...Object.entries(modes).map(([k,v])=>[(row.s.updateMode===k?'✓ ':'')+v,'mode:'+k]),[row.s.releaseNotifications?'Выключить уведомления':'Включить уведомления','notify_toggle'],['Проверить обновления','update'],...(row.s.engine!=='V'+release.version?[['Перейти к обновлению','migrate']]:[]),...BACK]);
 // Buttons that change persistent state are revision-bound: old menus cannot overwrite new data.
 if(cb&&revision!==row.s.session+'.'+row.rev)return display('Меню устарело. Открой /menu.');
 if(command==='/sandbox'||command==='/test'||command==='/test_ai'||command==='/test_prose'||command==='/test_story'||action.startsWith('sandbox_')){
  if(!s.consentAt||s.engine!==VERSION)return display('Полигон недоступен для этой версии или без согласия.',BACK);
  return interactiveSandbox({db:env.DB,id,session:s.session,action:command==='/sandbox'?'sandbox_view':command==='/test'?'sandbox_turn':command==='/test_ai'?'sandbox_turn_ai':command==='/test_prose'?'sandbox_turn_prose':command==='/test_story'?'sandbox_turn_story':action,raw:['/test','/test_ai','/test_prose','/test_story'].includes(command)?text.replace(/^\/test(?:_ai|_prose|_story)?(?:@[^\s]+)?\s*/,''):'',request:update.update_id,display,ai:env.AI});
 }
 // Only explicitly selected sandbox text mode handles ordinary messages.
 // Any normal menu/command navigation closes it without changing world time.
 if(!cb&&!command&&s.screen==='menu'&&s.consentAt&&s.engine===VERSION&&await sandboxTextMode(env.DB,id,s.session,update.update_id)){
  return interactiveSandbox({db:env.DB,id,session:s.session,action:'sandbox_turn_text',raw:text,request:update.update_id,display,ai:env.AI});
 }
 if(cb||command)await sandboxTextMode(env.DB,id,s.session,update.update_id,true);
 let a=action;
 if(command)a=({'/start':'menu','/menu':'menu','/new':'new','/continue':'continue','/saves':'archive','/archive':'archive','/settings':'settings','/help':'help','/admin':'admin','/profile':'profile','/status':'status','/skills':'skills','/inventory':'inventory','/equipment':'equipment','/time':'time','/location':'location','/pause':'pause','/skip':'skip','/save':'save','/quicksave':'save','/checkpoint':'checkpoint','/backup':'save','/export':'export','/memory':'memory','/timeline':'timeline','/journal':'journal','/npc':'npc','/relations':'relations','/world':'world','/recap':'recap','/consistency':'consistency','/correct':'correct','/update':'update','/migrate':'migrate','/update-status':'update_settings','/update-settings':'update_settings','/delete_data':'privacy','/compatibility':'compatibility','/releases':'releases','/style':'pref:style','/restart':'new'})[command]||'unsupported';
 // All migrations are revision-checked and committed with the backup in the same row.
 const apply=a==='apply_update:'+release.version;
 if(a.startsWith('apply_update:')&&!apply)return display('Предложение устарело. Проверь обновления заново.',[['Обновления','update_settings']]);
 const explicit=['update','migrate'].includes(a)||apply;
 const decision=migrationDecision(s,release,explicit);
 const safeActions=['menu','settings','update_settings','archive','export','export_public','export_full','memory','timeline','journal','npc','relations','world','recap','consistency','correct','prune_backup','prune_backup_confirm','privacy','delete_confirm','delete_execute','source_yes','notify_toggle','help','rules','admin','support','releases','compatibility','diagnostics','diagnostics_release_readiness','diagnostics_ai','diagnostics_narrative','diagnostics_dynamic','diagnostics_living','diagnostics_psychology','diagnostics_social','diagnostics_combat','diagnostics_development','diagnostics_research','diagnostics_economy','diagnostics_politics','diagnostics_geography','diagnostics_storylines','diagnostics_worlds','diagnostics_integration','diagnostics_saves','diagnostics_large_saves','diagnostics_archive','diagnostics_selective','diagnostics_resilience','diagnostics_external','diagnostics_backup_versions','diagnostics_version_catalog','diagnostics_independent_mirror','diagnostics_independent_restore','diagnostics_portable','diagnostics_portable_export','diagnostics_backup_health','diagnostics_separate_recovery','catalog','status','skills','inventory','equipment','time','location','pause','skip'];
 const safe=safeActions.includes(a)||a.startsWith('wp:')||a.startsWith('mode:')||a.startsWith('pref:')||a==='pref_confirm'||(!a&&s.screen.startsWith('pref:'));
 const offered=()=>display('Доступно обновление V'+release.version+' ('+release.type+').\nТвои данные останутся на сервере; перед переходом создаётся резервная копия. '+(release.type==='MAJOR'?'Крупное обновление требует подтверждения.':'Выбери, когда перейти.'),[['Подтвердить обновление','apply_update:'+release.version],['Позже','update_settings'],['Экспортировать данные','export']]);
 if(decision!=='current'){
  if(decision==='auto'&&(!safe||a==='menu'||explicit)||decision==='confirm'&&apply){
   if(!await verifyPackage())return display('Обновление заблокировано: пакет не проверен. Данные не изменены.',[['Обновления','update_settings'],['Экспорт','export']]);
   let next;try{next=migratePlayer(s,release,apply)}catch{return display('Переход пока заблокирован. Резервные копии и данные сохранены. Если их пять, экспортируй данные и освободи место в архиве.',[['Экспорт','export'],['Архив','archive'],['Обновления','update_settings']]);}
   if(!await change(next))return;
   return display('✅ Обновление до V'+release.version+' завершено.\nРезервная копия создана. Анкета, настройки и сохранения сохранены. История не запущена.',[['Продолжить в меню','menu'],['Обновления','update_settings']]);
  }
  if(decision==='confirm'&&(explicit||!safe||(a==='menu'&&s.seenRelease!==release.version))){
   if(a==='menu'&&s.seenRelease!==release.version){if(!await change({...s,seenRelease:release.version}))return;}
   return offered();
  }
  if(explicit||!safe){
   if(decision==='source')return display('Сначала разреши источник GitHub. Переход не выполнен.',[['Разрешить','source_yes'],['Экспорт','export']]);
   if(decision==='deferred')return display('Новая версия доступна. Выбран ручной режим.',[['Проверить обновления','update'],['Экспорт','export']]);
   return display('Для этой версии нет проверенного пути миграции. Данные сохранены.',[['Обновления','update_settings'],['Экспорт','export']]);
  }
 }
 if(apply||a==='migrate')return display('Нет доступной миграции.',[['Обновления','update_settings']]);
 if(a==='menu'||a==='continue'){
  if(s.sourceConsent&&s.updateMode!=='manual'&&validVersion(s.engine?.replace(/^V/,''))&&compareVersions(buildChannel.version,s.engine.replace(/^V/,''))>0&&buildChannel.version!==release.version&&s.seenChannelVersion!==buildChannel.version){
   if(!await change({...s,seenChannelVersion:buildChannel.version,lastUpdate:await buildStatus(),screen:'menu'}))return;
   await display('Доступен Stable V'+buildChannel.version+'. Telegram-адаптер пока не готов к переходу.');
   return menu();
  }
  if(s.sourceConsent&&s.updateMode!=='manual'&&!s.lastUpdate){const result=await buildStatus();if(!await change({...s,lastUpdate:result,screen:'menu'}))return;}
  else if(s.screen!=='menu'&&!await change({...s,screen:'menu'}))return;
  if(a==='continue')await display('Нет активной истории. Анкета доступна через «Новая реинкарнация».');
  return menu();
 }
 if(['archive','settings','admin','help','privacy','update_settings','rules','save'].includes(a)&&s.screen!=='menu'){if(!await change({...s,screen:'menu',pendingPref:null}))return;}
 if(a==='new'||a==='edit_profile'){
  if(!await change({...s,screen:'draft',section:a==='edit_profile'||s.confirmed?0:s.section,confirmed:false,compatibilityReview:null}))return;
  return section();
 }
 if(a==='catalog')return display(header('КАТАЛОГ МИРОВ')+'Предварительный просмотр оригинальных миров. Можно изменить эпоху, линию и числовой ключ генерации. Внешний канон не проверяется автоматически.',[['Фэнтези','wp:fantasy:42:early:canonical'],['Научная фантастика','wp:science:42:late:canonical'],['Современность','wp:modern:42:late:canonical'],['Перейти к анкете','new'],...BACK]);
 if(a.startsWith('wp:')){
  const m=/^wp:(fantasy|science|modern):(\d{1,10}):(early|late):(canonical|alternate)$/.exec(a);
  if(!m||Number(m[2])>4294967295)return display('Неизвестный вариант мира.',[['Каталог миров','catalog'],...BACK]);
  const spec={genre:m[1],seed:Number(m[2]),era:m[3],timeline:m[4]},p=worldPreview(generateWorld(spec));
  const link=(seed,era,timeline)=>'wp:'+spec.genre+':'+seed+':'+era+':'+timeline;
  return display(header('ОРИГИНАЛЬНЫЙ МИР')+p.name+' · '+p.genre+'\nКлюч: '+spec.seed+'\nЭпоха: '+p.era+' · год '+p.year+'\nЛиния: '+p.timeline+'\nЭнергия: '+p.energy+' · предел '+p.energyCap+'\n'+p.physical+'\n'+p.technology+'\nНароды: '+p.peoples.join(', ')+'\nКультуры: '+p.cultures.join(', ')+'\nПоселения: '+p.locations.join(', ')+'\n\nИстория мира:\n'+p.history.join('\n')+'\n\nКод для первого поля раздела «Мир и появление»:\n'+p.id+'\n\nПросмотр не сохраняется и не выбирает мир. История не запущена.',[['Другой ключ',link((spec.seed+1)>>>0,spec.era,spec.timeline)],['Другая эпоха',link(spec.seed,spec.era==='early'?'late':'early',spec.timeline)],['Другая временная линия',link(spec.seed,spec.era,spec.timeline==='canonical'?'alternate':'canonical')],['Каталог миров','catalog'],...BACK]);
 }
 if(a==='profile'){if(validSection(0,clean(s.profile[0]))&&validSection(1,clean(s.profile[1]))&&s.screen!=='review'&&!s.confirmed){if(!await change({...s,screen:'review'}))return;}return preview();}
 if(a==='confirm_profile'){
  if(s.screen!=='review'||!validSection(0,clean(s.profile[0]))||!validSection(1,clean(s.profile[1])))return display('Сначала заполни обязательные поля и открой предварительный просмотр.',[['Анкета','new'],...BACK]);
  if(preflight(s.profile).issues.length)return display('Анкета содержит конфликт. '+preflight(s.profile).issues.join('\n'),[['Проверить совместимость','compatibility'],['Изменить анкету','edit_profile'],...BACK]);
  if(!await change({...s,confirmed:true,screen:'menu',memory:indexProfile(memoryFor(s),s.profile)}))return;
  return display(header('РЕИНКАРНАЦИЯ')+'Анкета подтверждена и сохранена как черновик. Полная совместимость и запуск истории пока недоступны.',BACK);
 }
 if(a==='prev_section'||a==='skip_section'||(!a&&!command&&s.screen==='draft')){
  if(s.screen!=='draft')return display('Открой анкету.',[['Анкета','new']]);
  let n=s.section,profile=[...s.profile];
  if(a==='prev_section')n=Math.max(0,n-1);
  else if(a==='skip_section'){if(n<2)return section();profile[n]=null;n++}
  else{if(text.length>700||!validSection(n,text))return display('Проверь формат и обязательные поля. Максимум 700 символов на раздел.');profile[n]=text;n++}
  if(!await change({...s,profile,section:Math.min(7,n),screen:n===8?'review':'draft',confirmed:false,compatibilityReview:JSON.stringify(profile)===JSON.stringify(s.profile)?s.compatibilityReview:null}))return;
  return n===8?preview():section();
 }
 if(a==='archive')return archive();
 if(a==='prune_backup')return display('Удалить только старейшую резервную копию обновления? Сначала экспортируй данные. Текущая анкета и обычные сохранения останутся.',[['Экспорт','export'],['Подтвердить удаление','prune_backup_confirm'],...BACK]);
 if(a==='prune_backup_confirm'){if(!s.migrationBackups?.length)return archive();if(!await change({...s,migrationBackups:s.migrationBackups.slice(1)}))return;return archive();}
 if(a==='save'||a==='checkpoint')return display('Создать полную серверную копию анкеты и памяти? В будущем она может содержать скрытые сведения; копия остаётся на сервере. Для файла без спойлеров используй /export.',[['Подтвердить полную копию',a==='checkpoint'?'checkpoint_full':'save_full'],...BACK]);
 if(a==='save_full'||a==='checkpoint_full'){
  if(s.saves.length>=5)return display('Достигнут лимит 5 снимков предварительной анкеты. Экспортируй данные. Новые снимки пока не создаются.',BACK);
  const memory=a==='checkpoint_full'?markCheckpoint(memoryFor(s),['manual']):memoryFor(s);
  const snapshot={memory,compatibilityReview:s.compatibilityReview||null,at:new Date().toISOString(),profile:[...s.profile],settings:{...s.settings},confirmed:s.confirmed,section:s.section,engine:s.engine};
  if(!await change({...row.s,memory,saves:[...s.saves,snapshot]}))return;
  return archive();
 }
 if(a.startsWith('load:')){
  const i=Number(a.slice(5));if(!s.saves[i])return archive();
  return display('Загрузить снимок №'+(i+1)+'? Текущая анкета, настройки и память будут заменены, остальные снимки сохранятся.',[['Подтвердить загрузку','restore:'+i],...BACK]);
 }
 if(a.startsWith('restore:')){
  const v=s.saves[Number(a.slice(8))];if(!v)return archive();
  if(!await change({...s,profile:[...v.profile],settings:{...v.settings},confirmed:!!v.confirmed,section:v.section,screen:v.confirmed?'menu':'draft',memory:memoryFor(v),compatibilityReview:v.compatibilityReview||null}))return;
  return v.confirmed?menu():section();
 }
 if(a==='export')return display('Выбери состав файла. Полный экспорт может раскрыть скрытые сюжетные сведения. Открытая копия не подходит для полного восстановления.',[['Без спойлеров','export_public'],['Полный экспорт (со спойлерами)','export_full'],...BACK]);
 if(a==='export_public'||a==='export_full'){
  const f=new FormData();f.set('chat_id',id);f.set('document',new Blob([JSON.stringify(exportDraft(s,a==='export_full'),null,2)],{type:'application/json'}),'MLW_MEMORY_DRAFT.json');
  await telegram(env,'sendDocument',f);return;
 }
 if(['memory','timeline','journal','npc','relations','world','recap','consistency','correct'].includes(a)){
  if(!s.memory&&!await change({...s,memory:memoryFor(s)}))return;
  const m=publicMemory(memoryFor(row.s));
  const nav=[['Хронология','timeline'],['Журнал','journal'],['NPC','npc'],['Отношения','relations'],['Мир','world'],['Краткое резюме','recap'],['Согласованность','consistency'],['Экспорт','export'],...BACK];
  const facts=m.facts.filter(r=>r.kind==='profile'&&!m.facts.some(x=>x.id===r.id&&x.version>r.version)&&r.status!=='unknown');
  const list=rs=>rs.length?rs.slice(-10).map(r=>r.id+' · '+r.text).join('\n'):'Нет записей.';
  const views={
   memory:'Серверная память · согласие принято.\nАнкета: '+(row.s.confirmed?'подтверждена':'не подтверждена')+'\nРабочая: ожидание\nНедавние события: '+m.recent.length+'\nАрхив: '+m.archive.reduce((n,x)=>n+x.records.length,0)+'\nФакты анкеты: '+facts.length+'\nПамять NPC: история не запущена\nПамять мира: '+m.world_memory.length+'\nСкрытые сведения не отображаются\nОткрытые линии: '+m.open_threads.length+'\nЗначимые ходы: '+m.significant_turns+'\nСнимки: '+row.s.saves.length,
   timeline:'Игровое время не запущено.\n'+list([...m.archive.flatMap(x=>x.records),...m.recent]),
   journal:'Подтверждённая анкета — заявления игрока, не события мира.\n'+list(facts),
   npc:'История не запущена. NPC ещё не встретились.',
   relations:'История не запущена. Начальные пожелания анкеты не являются установленными отношениями.',
   world:'Выбранный мир (анкета): '+(profileInfo(row.s).world||'Не выбран')+'\nСостояние мира: не запущено.\n'+list(m.world_memory),
   recap:'История не запущена.\n'+(row.s.confirmed?list(facts):'Анкета не подтверждена.'),
   consistency:'Проверка формата памяти пройдена при записи. Проверка канона и игрового мира ещё недоступна.',
   correct:'Для исправления анкеты используй /profile → «Изменить анкету». Игровых событий пока нет.'
  };
  return display(header(a==='memory'?'ДОЛГОВРЕМЕННАЯ ПАМЯТЬ':{timeline:'ХРОНОЛОГИЯ',journal:'ЖУРНАЛ',npc:'NPC',relations:'ОТНОШЕНИЯ',world:'МИР',recap:'РЕЗЮМЕ',consistency:'СОГЛАСОВАННОСТЬ',correct:'ИСПРАВЛЕНИЯ'}[a])+views[a],a==='memory'?nav:[['Память','memory'],...BACK]);
 }
 if(a==='settings')return settings();
 if(a.startsWith('pref:')&&Object.hasOwn(PREFERENCES,a.slice(5))){
  const key=a.slice(5);
  if(!await change({...s,screen:'pref:'+key}))return;
  return display(header(PREFERENCES[key])+'Текущее: '+(s.settings[key]||'По умолчанию')+'\nВведи значение (до 300 символов).',BACK);
 }
 if(!a&&!command&&s.screen.startsWith('pref:')){
  const key=s.screen.slice(5);if(!Object.hasOwn(PREFERENCES,key)||text.length>300)return display('Значение не принято.');
  if(!await change({...s,pendingPref:{key,value:text},screen:'pref_confirm'}))return;
  return display('Сохранить личную настройку «'+PREFERENCES[key]+'»?\n'+text,[['Подтвердить','pref_confirm'],...BACK]);
 }
 if(a==='pref_confirm'){
  const p=s.pendingPref;if(s.screen!=='pref_confirm'||!p||!Object.hasOwn(PREFERENCES,p.key))return settings();
  if(!await change({...s,settings:{...s.settings,[p.key]:p.value},pendingPref:null,screen:'menu'}))return;return settings();
 }
 if(a==='source_yes'){
  const result=await stableStatus();
  if(!await change({...s,sourceConsent:true,lastUpdate:result,screen:'menu'}))return;
  return updates();
 }
 if(a==='update_settings')return updates();
 if(a==='notify_toggle'){
  if(!s.sourceConsent&&!s.releaseNotifications)return display('Для уведомлений сначала разреши источник GitHub.',[['Разрешить','source_yes'],['Обновления','update_settings']]);
  if(!await change({...s,releaseNotifications:!s.releaseNotifications}))return;return updates();
 }
 if(a.startsWith('mode:')&&['auto','semi','manual'].includes(a.slice(5))){
  if(!await change({...s,updateMode:a.slice(5)}))return;return updates();
 }
 if(a==='update'){
  if(!s.sourceConsent)return display('Сначала разреши проверку утверждённого источника.',[['Разрешить','source_yes'],...BACK]);
  const result=await stableStatus();
  if(!await change({...s,lastUpdate:result}))return;
  return updates();
 }
 if(a==='privacy')return display(PRIVACY,[['Отозвать согласие и удалить','delete_confirm'],...BACK]);
 if(a==='delete_confirm')return display('Удалить все анкеты, настройки, память, снимки и тестовый полигон с активного сервера? Операция необратима. Экспортируй их заранее.',[['Да, удалить данные','delete_execute'],['Отмена','menu']]);
 if(a==='delete_execute'){
  const r=await deleteSandboxAndPlayer(env.DB,id,s.session,row.rev);
  return send(r.meta.changes===1?'Активные игровые данные удалены, согласие отозвано. /start — новое согласие. Сообщения в Telegram и резервные копии провайдеров удаляются отдельно.':'Состояние изменилось. Повтори запрос.');
 }
 if(a==='rules')return display('🔒 9 модулей · 160 параметров · 48 команд\n'+REPO+'/blob/main/'+RELEASE_PATH+'engine.md',BACK);
 if(a==='help')return display(header('РУКОВОДСТВО')+'Доступно сейчас: /menu /new /profile /status /skills /inventory /equipment /time /location /compatibility /settings /save /saves /export /memory /timeline /journal /npc /relations /world /recap /consistency /correct /checkpoint /update /version /rules /privacy /delete_data /sandbox /test /test_ai /test_prose /test_story (только полигон).\n\nПолный официальный справочник: '+REPO+'/blob/main/engine/commands.md\nОстальные игровые команды будут подключены позже.',BACK);
 if(a==='support')return display(header('АДМИНИСТРАТОР МУЛЬТИВСЕЛЕННОЙ')+'Связь появится после подключения игрового повествования. Поддержка: '+REPO+'/issues',BACK);
 if(a==='admin')return display(header('АДМИНИСТРАТОР МУЛЬТИВСЕЛЕННОЙ')+'Связь появится после подключения игрового повествования. Поддержка: '+REPO+'/issues',[['Проверка игрового движка','diagnostics'],['Игровой полигон','sandbox_view'],...BACK]);
 if(a==='diagnostics'){
  let checks;try{checks=runDiagnostics()}catch{return display('Тест движка не пройден. Игровые данные не изменены.',BACK)}
  const names={clock:'Игровое время',world:'Независимые события',decisions:'Остановка перед выбором',privacy:'Скрытые сведения и знания NPC',npc:'Реакции и отношения NPC',memory:'Память и запрос контрольной точки',isolated:'Изоляция от анкеты'};
  return display(header('ПРОВЕРКА ИГРОВОГО ДВИЖКА')+'Искусственное тестовое состояние, не твоя история.\n\n'+Object.entries(checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nИстория не запущена. Результаты не сохранены в игровой памяти.',[['Готовность к релизу','diagnostics_release_readiness'],['Проверить ИИ на искусственном примере','diagnostics_ai'],['Проверить повествование','diagnostics_narrative'],['Проверить свободные действия','diagnostics_dynamic'],['Проверить живой мир','diagnostics_living'],['Проверить психологию NPC','diagnostics_psychology'],['Проверить отношения NPC','diagnostics_social'],['Проверить боевой движок','diagnostics_combat'],['Проверить развитие персонажа','diagnostics_development'],['Проверить исследования и развитие NPC','diagnostics_research'],['Проверить экономику и инвентарь','diagnostics_economy'],['Проверить политику и фракции','diagnostics_politics'],['Проверить географию и природу','diagnostics_geography'],['Проверить события и сюжетные линии','diagnostics_storylines'],['Проверить генерацию миров','diagnostics_worlds'],['Комплексная проверка','diagnostics_integration'],['Проверить серверные сохранения','diagnostics_saves'],['Проверить большие сохранения','diagnostics_large_saves'],['Проверить независимый архив','diagnostics_archive'],['Проверить выборочную память','diagnostics_selective'],['Проверить аварийное восстановление','diagnostics_resilience'],['Проверить внешнюю копию','diagnostics_external'],['Проверить версии внешних копий','diagnostics_backup_versions'],['Каталог автоматических копий','diagnostics_version_catalog'],['Независимые копии вне R2','diagnostics_independent_mirror'],['Восстановление без R2','diagnostics_independent_restore'],['Копия вне Cloudflare','diagnostics_portable'],['Автоматические резервные копии','diagnostics_backup_health'],['Восстановление в отдельной D1','diagnostics_separate_recovery'],['Игровой полигон','sandbox_view'],...BACK]);
 }
 if(a==='diagnostics_release_readiness'){
  return display(header('ГОТОВНОСТЬ К РЕЛИЗУ')+readinessText(await releaseReadiness(env,verifyPackage)),[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_ai'){
  if(s.lastDiagnosticAIAt&&Date.now()-s.lastDiagnosticAIAt<60000)return display('Повторная проверка ИИ доступна через минуту.',[['Проверка движка','diagnostics'],...BACK]);
  // Persist only delivery/rate-limit metadata; no synthetic facts or player data sent to AI.
  if(!await change({...s,lastDiagnosticAIAt:Date.now()}))return;
  let result;try{result=await coordinateTurn(diagnosticFixture(),{kind:'talk',npc:'n1',words:'synthetic'},env.AI)}catch{return display('Тест координатора не пройден. История не запущена.',BACK)}
  return display(header('ПРОВЕРКА ИИ')+(result.aiSource==='ai'?'✅ Workers AI выбрал разрешённое действие тестового NPC.':'⚠️ '+aiFailureText(result.aiReason)+' Сработал резервный выбор.')+'\nИгровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_narrative'){
  if(s.lastNarrativeAIAt&&Date.now()-s.lastNarrativeAIAt<60000)return display('Повторная проверка повествования доступна через минуту.',[['Проверка движка','diagnostics'],...BACK]);
  // Only rate-limit and delivery metadata may be persisted. Never persist the fixture.
  if(!await change({...s,lastNarrativeAIAt:Date.now()}))return;
  let result;try{result=await narrativeDiagnostics(env.AI)}catch{return display('Тест повествования не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={dialogue:'Реакция NPC и запись реплики',time:'Игровое время',causality:'Последствия и остановка перемещения',privacy:'Скрытые сведения',choice:'Свобода выбора',continuity:'Связность и память',isolated:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  const source=result.source==='ai'?'✅ ИИ выбрал допустимую реакцию и реплику.':'⚠️ '+aiFailureText(result.reason)+' Использован резервный вариант.';
  return display(header('ПРОВЕРКА ПОВЕСТВОВАНИЯ')+'Искусственный пример, не твоя история.\n\n'+report+'\n'+source+'\n\nТестовая сцена 1\n'+result.scenes[0]+'\n\nТестовая сцена 2\n'+result.scenes[1]+'\n\nИгровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_dynamic'){
  if(s.lastDynamicAIAt&&Date.now()-s.lastDynamicAIAt<60000)return display('Повторная проверка доступна через минуту.',[['Проверка движка','diagnostics'],...BACK]);
  if(!await change({...s,lastDynamicAIAt:Date.now()}))return;
  let result;try{result=await dynamicDiagnostics(env.AI)}catch{return display('Тест свободных действий не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={speech:'Распознавание обращений и точных слов',actions:'Свободный ввод: осмотр, ожидание, путь',constraints:'Отказ от неоднозначных и недоступных действий',time:'Причинность и время',decision:'Остановка до решения',privacy:'Изоляция скрытых сведений',isolation:'Изоляция состояния и черновика'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  const p=result.preview;
  const preview=p.source==='ai'?'✅ Получен ИИ-черновик, модельная проверка пройдена. Это не подтверждённый игровой факт и не сохранение.\n\n'+p.draft:'⚠️ '+proseFailureText(p)+' Использовано описание движка.';
  return display(header('ПРОВЕРКА СВОБОДНЫХ ДЕЙСТВИЙ')+'Фиксированный искусственный тест.\n\n'+report+'\n\n'+preview+'\n\nСцены по фактам движка:\n'+result.scenes.join('\n\n')+'\n\nИгровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_living'){
  let result;try{result=livingDiagnostics()}catch{return display('Тест живого мира не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={clock:'Мир не меняется в меню',transit:'Самостоятельные перемещения NPC',decision:'Остановка до решения игрока',goals:'Самостоятельные занятия и цели',relations:'Направленные отношения NPC',privacy:'Скрытые события и знания участников',recurrence:'Повторение распорядка без дублей',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ЖИВОГО МИРА')+'Искусственный мир.\n\n'+report+'\n\nНаблюдаемые события теста:\n'+result.publicExample.join('\n')+'\n\nТестовые события не сохранены. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_psychology'){
  let result;try{result=psychologyDiagnostics()}catch{return display('Тест психологии NPC не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={individual:'Индивидуальность характера',needs:'Потребности и игровое время',motivation:'Выбор занятия и смена приоритета целей',experience:'Влияние опыта и направленных отношений',reaction:'Изменение реакции на обращение',chronology:'Последовательность расчёта времени',pause:'Пауза и остановка до решения',privacy:'Скрытые показатели и личные знания NPC',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ПСИХОЛОГИИ NPC')+'Искусственные персонажи. Упрощённая модель мотивации.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_social'){
  let result;try{result=socialDiagnostics()}catch{return display('Тест отношений NPC не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={cooperation:'Развитие доверия через сотрудничество',friendship:'Независимая дружба и близость',individuality:'Личные предпочтения и соперничество',refusal:'Безответная симпатия и соблюдение отказа',mutual:'Взаимное начало отношений',conflict:'Конфликт, предательство и эмоциональные последствия',apology:'Извинение без автоматического прощения',repair:'Восстановление доверия и примирение',separation:'Расставание и личные границы',chronology:'Эмоции и причинность игрового времени',pause:'Пауза и остановка до решения',privacy:'Скрытые отношения и знания участников',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ОТНОШЕНИЙ NPC')+'Искусственные взрослые персонажи. Ограниченная модель социальных событий.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_saves'){
  let result;try{result=await serverSaveDiagnostics(env.DB)}catch{return display('Проверка серверных сохранений прервана. Реальная игровая история не запущена. Возможная временная тестовая запись удаляется при следующей проверке после истечения суток.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={create:'Создание отдельной тестовой записи',autosave:'Автосохранение подтверждённого хода',read:'Повторное чтение состояния из базы данных',duplicate:'Повторная доставка без повторного хода',stale:'Отклонение устаревших запросов',atomic:'Конкурирующие записи: только одна побеждает',rollback:'Ошибочный ход не изменяет сохранение',pause:'Пауза без изменения снимка',checkpoint:'Контрольная точка в единой записи состояния',corrupt:'Обнаружение повреждённого снимка',consent:'Восстановление только после явного подтверждения',recover:'Восстановление предыдущей проверенной копии',replay:'Продолжение после восстановления без старых действий',backup:'Запрет восстановления повреждённой копии',memory:'Согласованность времени, хода и памяти',isolation:'Изоляция тестовых записей друг от друга',cleanup:'Удаление временных тестовых записей'};
  return display(header('ПРОВЕРКА СЕРВЕРНЫХ СОХРАНЕНИЙ')+'Только искусственные записи в отдельной таблице D1.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nРеальная анкета, память и сохранения не изменены. История не запущена. Интерактивный тест доступен через /sandbox. Реальный игровой процесс остаётся заблокирован.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_large_saves'){
  let result;try{result=await largeSaveDiagnostics(env.DB)}catch{return display('Проверка больших сохранений прервана. Личная история не запущена. Временные тестовые записи очищаются при следующей проверке после истечения суток.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={parts:'Разделение снимка свыше 700 КБ',read:'Дословное восстановление всех событий',commit:'Атомарное продолжение истории',duplicate:'Повторная доставка без нового хода',recover:'Точный откат большого снимка',cleanup:'Удаление всех временных частей'};
  return display(header('ПРОВЕРКА БОЛЬШИХ СОХРАНЕНИЙ')+'Только искусственные записи. '+result.bytes+' байт, '+result.parts+' части.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nУчебный прогресс и личная история не изменены.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_archive'){
  let result;try{result=await archiveDiagnostics(env.DB)}catch{return display('Проверка независимого архива прервана. Личная история не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={separated:'Архив отделён от рабочего снимка',exact:'Восстановлены все записи и ссылки',incremental:'Новый ход добавляет только новые страницы',duplicate:'Повторная доставка без нового хода',restore:'Точный откат к прежнему корню архива',cleanup:'Удаление временного архива'};
  return display(header('ПРОВЕРКА НЕЗАВИСИМОГО АРХИВА')+'Только искусственные записи. '+result.bytes+' байт, '+result.pages+' страниц.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nУчебный прогресс и личная история не изменены.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_selective'){
  let result;try{result=await selectiveMemoryDiagnostics(env.DB)}catch{return display('Проверка выборочной памяти прервана. Личная история не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={selective:'Выборочное чтение без загрузки всего архива',versions:'Поиск старой и актуальной версий события',privacy:'Изоляция знаний NPC и скрытых фактов',append:'Обновление индекса при новом ходе',restore:'Возврат к прежнему индексу при откате',corrupt:'Отклонение повреждённого индекса, полный архив доступен',cleanup:'Удаление временных тестовых записей и индекса'};
  return display(header('ПРОВЕРКА ВЫБОРОЧНОЙ ПАМЯТИ')+'Только искусственные записи. Прочитано страниц событий: '+result.loadedPages+' из '+result.totalPages+'; страниц индекса: '+result.indexPages+'.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nУчебный прогресс и личная история не изменены. Игровые ходы используют выборку при подходящем индексе; иначе читают полный архив.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_backup_health'){
  const back=[['Проверка движка','diagnostics'],...BACK],title=header('АВТОМАТИЧЕСКИЕ РЕЗЕРВНЫЕ КОПИИ');
  try{
   const h=await backupHealth(env);if(h.status!=='observed')return display(title+(h.status==='disabled'?'R2 не включён.':'Пока нет подтверждённых записей планировщика. Дождись следующих 15-минутных запусков.')+' Только искусственный контрольный персонаж.',back);
   const format=w=>'Наблюдение: '+w.hours.toFixed(2)+' ч.\nЗавершённые интервалы: '+w.observed+' из '+w.expected+'; успешных: '+w.successful+'; пропущенных: '+w.missing+'; без успеха: '+w.failed+'.\nОшибки/неподтверждённые попытки: '+w.attemptFailures+'.';
   const times=slots=>slots.slice(-5).map(t=>new Date(t).toISOString()).join(', ');
   return display(title+'Только искусственный контрольный персонаж.\n\nПоследние 24 часа\n'+format(h.day)+'\n'+(h.ready24?'✅ 96 завершённых интервалов без сбоев.':'⏳ 24 ч без сбоев пока не подтверждены.')+'\n\nИстория наблюдения (до 7 суток)\n'+format(h)+
    (h.missing?'\nПоследние пропуски (UTC): '+times(h.missingSlots)+'. Причина не установлена: нет записи в журнале.':'')+
    (h.retrySlots.length?'\nПоследние интервалы с ошибками попыток (UTC): '+times(h.retrySlots)+'.':'')+
    (h.currentAttemptFailures?'\nОшибки незавершённого текущего интервала: '+h.currentAttemptFailures+'.':'')+
    '\nПоследний плановый запуск (UTC): '+new Date(h.last).toISOString()+'\nИтог: '+h.lastStatus+(h.fresh?'':' · нет свежего подтверждения')+'.\nУведомления владельца: '+(env.MLW_BACKUP_ALERTS==='enabled'?'включены при настроенном ID':'выключены')+'.\n\nЛичная история не запущена.',back);
  }catch{return display(title+'Журнал планировщика недоступен. Стабильность не подтверждена. Личная история не запущена.',back);}
 }
 if(a==='diagnostics_separate_recovery'){
  const back=[['Проверка движка','diagnostics'],...BACK],title=header('ВОССТАНОВЛЕНИЕ В ОТДЕЛЬНОЙ D1');
  if(!env.RECOVERY_DB)return display(title+'Отдельная пустая D1 не подключена (RECOVERY_DB). Рабочая база не используется как цель восстановления. Личная история не запущена.',back);
  let checks;try{checks=await separateRecoveryDiagnostics(env)}catch{return display(title+'Проверка прервана: изоляция, копия или очистка не подтверждены. Личная история не запущена.',back);}
  const names={isolated:'Отдельная база проверена',backup:'Копия R2 проверена',lost:'Временное исходное сохранение удалено',empty:'В целевой базе отсутствовала запись',confirmation:'Неверная контрольная сумма отклонена',exact:'Точное восстановление архива и состояния',continued:'Продолжение без повторного хода',sourceAbsent:'Исходное сохранение не воссоздано',cleanup:'Временные записи удалены'};
  return display(title+'Только искусственные записи. Рабочая D1 не удаляется.\n\n'+Object.entries(checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nЛичная история не запущена.',back);
 }
 if(a==='diagnostics_portable'||a==='diagnostics_portable_export'){
  const back=[['Проверка движка','diagnostics'],...BACK],title=header('КОПИЯ ВНЕ CLOUDFLARE');
  const owner=env.MLW_PORTABLE_EXPORT_CHAT_ID;
  if(typeof owner!=='string'||! /^[1-9][0-9]{0,15}$/.test(owner))return display(title+'Экспорт выключен: требуется настройка MLW_PORTABLE_EXPORT_CHAT_ID. ID этого личного чата: '+id+'. Личная история не запущена.',back);
  if(owner!==id)return display(title+'Экспорт доступен только назначенному владельцу. Личная история не запущена.',back);
  if(a==='diagnostics_portable')return display(title+'Только три ревизии искусственного контрольного персонажа. Файл будет отправлен в этот личный чат по подтверждению. Скачай его и сохрани SHA-256 отдельно на устройстве вне Cloudflare. Личная история не запущена.',[['Отправить только искусственный архив','diagnostics_portable_export'],...back]);
  if(!env.RECOVERY_DB||env.RECOVERY_DB===env.DB)return display(title+'Отдельная база не подключена. Экспорт отменён.',back);
  try{
   const isolated={RECOVERY_DB:env.RECOVERY_DB,MLW_EXTERNAL_SYNTHETIC:env.MLW_EXTERNAL_SYNTHETIC,MLW_EXTERNAL_VERSIONS:env.MLW_EXTERNAL_VERSIONS,MLW_INDEPENDENT_MIRROR:env.MLW_INDEPENDENT_MIRROR};
   const archive=await buildPortableBackup(isolated);
   const form=new FormData();form.set('chat_id',id);form.set('document',new Blob([archive.body],{type:'application/json'}),'mlw-synthetic-portable-v1.json');
   form.set('caption','Только искусственные данные. SHA-256 файла: '+archive.fileChecksum+' · '+archive.bytes+' байт. Сохрани файл и контрольную сумму отдельно. Личная история не запущена.');
   await telegram(env,'sendDocument',form);
   return display(title+'Архив отправлен. Независимое хранение ещё требует скачивания файла. Автономное восстановление выполняется локально из проверенной копии. Личная история не запущена.',back);
  }catch{return display(title+'Экспорт не подтверждён: ошибка проверки или доставки. Личная история не запущена.',back);}
 }
 if(a==='diagnostics_independent_mirror'||a==='diagnostics_independent_restore'){
  const back=[['Проверка движка','diagnostics'],...BACK],catalogMode=a==='diagnostics_independent_mirror',title=header(catalogMode?'НЕЗАВИСИМЫЕ КОПИИ ВНЕ R2':'ВОССТАНОВЛЕНИЕ БЕЗ R2');
  const isolated={RECOVERY_DB:env.RECOVERY_DB,MLW_EXTERNAL_SYNTHETIC:env.MLW_EXTERNAL_SYNTHETIC,MLW_EXTERNAL_VERSIONS:env.MLW_EXTERNAL_VERSIONS,MLW_INDEPENDENT_MIRROR:env.MLW_INDEPENDENT_MIRROR};
  // Check direct alias before stripping source bindings.
  if(!env.RECOVERY_DB||env.RECOVERY_DB===env.DB||env.MLW_INDEPENDENT_MIRROR!=='enabled')return display(title+'Отдельное хранилище не подключено или не включено. Личная история не запущена.',back);
  try{
   const catalog=await independentMirrorCatalog(isolated);
   if(catalog.status==='disabled')return display(title+'Независимое резервирование не включено. Личная история не запущена.',back);
   if(catalogMode){
    const lines=catalog.entries.map(e=>'Ревизия '+e.revision+': '+(e.status==='verified'?'✅ SHA-256 проверена · '+e.bytes+' байт · частей: '+e.parts+' · '+e.checksum.slice(0,12)+'…':e.status==='missing'?'⏳ отсутствует':'❌ целостность не подтверждена'));
    return display(title+'Только искусственные записи. Каталог в отдельной D1; R2 не читается.\n\n'+lines.join('\n')+'\n\nПроверено '+catalog.verified+' из 3. '+(catalog.status==='ready'?'Все три версии доступны.':'Ожидается полная проверенная серия.')+'\nЛичная история не запущена.',back);
   }
   if(catalog.status!=='ready')return display(title+'Проверено '+catalog.verified+' из 3. Восстановление пока не подтверждено. Личная история не запущена.',back);
   const checks=await independentRecoveryDiagnostics(isolated);
   const names={independent:'Три независимые ревизии проверены',empty:'Временная цель пуста',confirmation:'Точная ревизия и контрольная сумма обязательны',exact:'Дословное восстановление архива и состояния',nonOverwrite:'Существующий снимок не перезаписывается',continued:'Продолжение без повторного хода',originalUnchanged:'Независимая копия сохранена',cleanup:'Временные записи удалены'};
   return display(title+'Только искусственные записи. Восстановление выполняется в отдельной D1 без доступа к R2 и рабочим сохранениям. Рабочие хранилища не удаляются.\n\n'+Object.entries(checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nЗащита от потери всего аккаунта Cloudflare не проверена. Личная история не запущена.',back);
  }catch{return display(title+'Проверка прервана: изоляция или целостность не подтверждены. Личная история не запущена.',back);}
 }
 if(a==='diagnostics_version_catalog'){
  const back=[['Проверка движка','diagnostics'],...BACK],title=header('КАТАЛОГ АВТОМАТИЧЕСКИХ КОПИЙ');
  try{
   const catalog=await automaticVersionCatalog(env);
   if(catalog.status==='disabled')return display(title+'Автоматические версии не включены. Личная история не запущена.',back);
   const lines=catalog.entries.map(e=>'Ревизия '+e.revision+': '+(e.status==='verified'?'✅ SHA-256 проверена · '+e.bytes+' байт · '+e.checksum.slice(0,12)+'…':e.status==='missing'?'⏳ отсутствует':'❌ целостность не подтверждена'));
   return display(title+'Только отдельный искусственный контрольный персонаж. Каталог читается из R2.\n\n'+lines.join('\n')+'\n\nПроверено '+catalog.verified+' из 3. '+(catalog.status==='ready'?'Все три версии доступны.':'Серия из трёх версий пока не подтверждена.')+'\nЛичная история не запущена.',back);
  }catch{return display(title+'Каталог недоступен или некорректен. Целостность не подтверждена. Личная история не запущена.',back);}
 }
 if(a==='diagnostics_backup_versions'){
  const back=[['Проверка движка','diagnostics'],...BACK],title=header('ПРОВЕРКА ВЕРСИЙ ВНЕШНИХ КОПИЙ');
  if(!env.BACKUP_BUCKET||env.MLW_EXTERNAL_SYNTHETIC!=='enabled')return display(title+'R2 не подключён или не включён. Личная история не запущена.',back);
  let checks;try{checks=await versionedRecoveryDiagnostics(env.DB,env.BACKUP_BUCKET)}catch{return display(title+'Проверка прервана. Восстановление не подтверждено. Личная история не запущена.',back);}
  const names={retained:'Три ревизии сохранены отдельно',idempotent:'Повторная запись не заменяет ревизию',corrupt:'Повреждённая основная копия отклонена',independent:'Последняя ревизия доступна независимо',nonOverwrite:'Существующее сохранение не перезаписывается',lost:'Удалено только временное сохранение D1',confirmation:'Точная ревизия и контрольная сумма обязательны',exact:'Последняя ревизия восстановлена дословно',continued:'Продолжение без повторного хода',clean:'Все временные записи удалены'};
  return display(title+'Только искусственные записи. Планировщик не изменён.\n\n'+Object.entries(checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nЛичная история не запущена.',back);
 }
 if(a==='diagnostics_external'){
  const back=[['Проверка движка','diagnostics'],...BACK];
  if(!env.BACKUP_BUCKET||env.MLW_EXTERNAL_SYNTHETIC!=='enabled')return display(header('ПРОВЕРКА ВНЕШНЕЙ КОПИИ')+'R2 не подключён или не включён. Восстановление после потери всей D1 ещё не проверено в облаке. Личная история не запущена.',back);
  let checks;try{checks=await externalRecoveryDiagnostics(env.DB,env.BACKUP_BUCKET)}catch{return display(header('ПРОВЕРКА ВНЕШНЕЙ КОПИИ')+'Проверка прервана. Внешняя копия не подтверждена. Личная история не запущена.',back);}
  const names={external:'Две ревизии записаны вне D1',verified:'Содержимое и контрольная сумма проверены',idempotent:'Повторная запись без дублирования',lost:'Удалены все строки искусственного сохранения в D1',confirmation:'Требуется подтверждение точной версии',nonOverwrite:'Существующий снимок не перезаписывается',restore:'Дословное восстановление архива и состояния',continued:'Продолжение без повторного хода',clean:'Временные записи и внешняя копия удалены'};
  return display(header('ПРОВЕРКА ВНЕШНЕЙ КОПИИ')+'Только искусственные записи. Тест имитирует полную потерю одного сохранения, не удаляет базу D1.\n\n'+Object.entries(checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nУчебный прогресс и личная история не изменены.',back);
 }
 if(a==='diagnostics_resilience'){
  let result;try{result=await resilienceDiagnostics(env.DB)}catch{return display('Проверка аварийного восстановления прервана. Личная история не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={projection:'Игровой ход с выборочной памятью',exact:'Все прежние события и новые записи сохранены',independent:'Независимые строки пережили удаление рабочего архива',confirmation:'Восстановление требует подтверждения',restore:'Дословное восстановление после потери архива',missing:'Восстановление после удаления рабочего снимка',continue:'Продолжение без повторного хода',cleanup:'Удаление обеих временных копий'};
  return display(header('ПРОВЕРКА АВАРИЙНОГО ВОССТАНОВЛЕНИЯ')+'Только искусственные записи. Выборка: '+result.loadedPages+' из '+result.totalPages+' страниц событий; индекс: '+result.indexPages+'.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nКопии разделены внутри D1, не защищают от потери всей базы. Учебный прогресс и личная история не изменены.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_integration'){
  let result;try{result=await integrationDiagnostics()}catch{return display('Комплексная проверка не пройдена. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={world:'Единые законы мира и совместимость энергии',input:'Свободные действия и повествование по фактам',retries:'Повторный запрос и устаревшая ревизия',pause:'Меню и пауза без хода времени',economy:'Работа, ресурсы, ремесло и сохранение денег',diplomacy:'Дипломатия и репутация за выполненную работу',npc:'Самостоятельные цели, отношения и исследования NPC',development:'Обучение, выбор техники и трансформация',geography:'Открытие маршрута и путешествия',quest:'Задания, отложенные последствия и ссылки памяти',decisions:'Остановка перед выбором и явное решение',combat:'Боевые ограничения, прекращение боя и отдых',continuity:'Согласованность симуляции при разных интервалах времени',memory:'Архив, причинные ссылки и запрос контрольной точки',privacy:'Разделение открытой и скрытой памяти',recovery:'Восстановление тестового снимка и проверка целостности',isolation:'Изоляция от реальной анкеты и истории'};
  return display(header('КОМПЛЕКСНАЯ ПРОВЕРКА ДВИЖКА')+'Искусственные миры. '+result.turns+' последовательных ходов; '+result.days+' игровых суток суммарно в трёх мирах.\n\n'+Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n')+'\n\nСнимок проверен только в оперативной памяти. Тест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_worlds'){
  let result;try{result=worldDiagnostics()}catch{return display('Тест генерации мира не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={generation:'Воспроизводимая генерация оригинальных миров',genres:'Разные законы фэнтези, фантастики и современности',eras:'Исторические эпохи и доступные технологии',cultures:'Народы, культуры и поселения',timelines:'Различие основной и альтернативной истории мира',energy:'Ограничения энергии, способностей и снаряжения',compatibility:'Проверка происхождения, эпохи и законов',canon:'Отказ подтверждать неизвестный внешний канон',noGrants:'Отсутствие автоматической выдачи сил и имущества',geography:'Подключение географии, климата и ресурсов',subsystems:'Единая работа экономики, дипломатии, NPC и отношений',development:'Подключение развития, исследований и боевых ограничений',story:'Сюжетные возможности, последствия и память',integrity:'Контроль согласованности правил мира',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ГЕНЕРАЦИИ МИРОВ')+'Искусственные оригинальные миры. Ограниченная процедурная модель.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_storylines'){
  let result;try{result=storylineDiagnostics()}catch{return display('Тест сюжетных линий не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={opportunities:'Возникновение событий по состоянию мира и ресурсов',choice:'Добровольное принятие, отказ и отказ от продолжения задания',evidence:'Выполнение задания только по подтверждённому действию',deadline:'Истечение сроков, пропущенные возможности и неудачи',autonomy:'Независимое решение задач и развитие целей NPC',consequence:'Отложенные последствия и отсутствие повторной награды',branches:'Альтернативные ветки по подтверждённым исходам',timelines:'Разделение заданных канонических и альтернативных линий',chance:'Условная вероятность без повторного розыгрыша',diplomacy:'Связь с дипломатическими событиями',discovery:'Обнаружение местных возможностей и скрытые линии',interruption:'Пауза и остановка перед решением без выполнения задания',memory:'Причинная память и запрос контрольной точки',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА СОБЫТИЙ И СЮЖЕТНЫХ ЛИНИЙ')+'Искусственный мир. Ограниченные заданные сюжетные возможности.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_geography'){
  let result;try{result=geographyDiagnostics()}catch{return display('Тест географии не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={map:'Регионы, поселения, местность и расстояния',discovery:'Изучение окрестностей и открытие маршрутов',transport:'Выбор пути и способа передвижения',weather:'Региональная погода и природные явления',climate:'Климат, сезоны и игровой календарь',daylight:'День, ночь и сезонная длительность света',travel:'Влияние погоды на путь и остановка при закрытии маршрута',npc:'Ограничение самостоятельных путешествий NPC',economy:'Погода, добыча и ограниченное восстановление ресурсов',ecology:'Динамика флоры и фауны в пределах экосистемы',privacy:'Локальные наблюдения и скрытые сведения',time:'Игровое время, пауза, причинность и отсутствие дублей',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ГЕОГРАФИИ И ПРИРОДЫ')+'Искусственный мир. Условная модель климата и экосистем.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_politics'){
  let result;try{result=politicsDiagnostics()}catch{return display('Тест политики не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={autonomy:'Независимые решения фракций и двусторонние отношения',diplomacy:'Союзы, торговые договоры и отказ от соглашения',embargo:'Эмбарго и ограничение торговли',supply:'Конечные запасы, снабжение и содержание поселений',territory:'Территориальные правила и реакция на дефицит',borders:'Границы, пропуска и членство',agency:'Вступление, выход и запрос разрешения по выбору игрока',reputation:'Репутация по подтверждённым поступкам',news:'Доставка местных новостей и запоминание после знакомства',knowledge:'Скрытые фракции и знания участников',time:'Игровое время, пауза и отсутствие дублей',memory:'Память и контрольные точки политических событий',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ПОЛИТИКИ И ФРАКЦИЙ')+'Искусственные государства и организации. Условная модель дипломатии.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_economy'){
  let result;try{result=economyDiagnostics()}catch{return display('Тест экономики не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={inventory:'Инвентарь, количество и вместимость',resources:'Конечные запасы и время добычи',ownership:'Собственность, доступ и местоположение',prices:'Цены в зависимости от запасов',trade:'Обмен товарами и сохранение денег',limits:'Отказ при отсутствии средств или товара',craft:'Ремесло и расход материалов',condition:'Износ, поломка и ремонт',equipment:'Экипировка и износ в бою',employment:'Работа и оплата из средств работодателя',interruption:'Прерывание и изменение условий сделки',autonomous:'Самостоятельное хозяйственное занятие NPC',memory:'Память и скрытые экономические события',agency:'Явный выбор хозяйственного действия',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ЭКОНОМИКИ И ИНВЕНТАРЯ')+'Искусственная экономика учебного мира. Условная валюта и конечные ресурсы.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_research'){
  let result;try{result=researchDiagnostics()}catch{return display('Тест исследований не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={autonomy:'Самостоятельное исследование NPC',talent:'Индивидуальная скорость обучения',goals:'Приоритет целей и отдых при усталости',learning:'Освоение доступных техник и ограничения происхождения',composition:'Процедурное создание техники из известных компонентов',limits:'Энергетическая совместимость и ограничение стоимости',repeat:'Отсутствие дублей и применение к боевым параметрам NPC',failure:'Неудачный эксперимент без новой способности',interruption:'Остановка перед решением и прерывание занятия',consistency:'Согласованность игрового времени',privacy:'Личные знания и скрытые исследования',player:'Явное создание и выбор техники игроком',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА ИССЛЕДОВАНИЙ И РАЗВИТИЯ NPC')+'Искусственные персонажи. Ограниченные процедурные правила учебного мира.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_development'){
  let result;try{result=developmentDiagnostics()}catch{return display('Тест развития персонажа не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={practice:'Практика, затраты и игровое время',potential:'Индивидуальный предел потенциала',learning:'Обучение и условия освоения',world:'Законы мира и наследственные ограничения',awakening:'Пробуждение скрытой способности',equipment:'Явный выбор освоенной техники',evolution:'Устойчивая эволюция без повторного бонуса',transformation:'Трансформация, возврат и расход энергии',overload:'Прекращение формы при перегрузке',interruption:'Остановка перед решением и уход наставника',agency:'Свободные действия и отсутствие автоматических даров',memory:'Память развития и запрос контрольной точки',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА РАЗВИТИЯ ПЕРСОНАЖА')+'Искусственный персонаж. Условные правила учебного мира.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='diagnostics_combat'){
  let result;try{result=combatDiagnostics()}catch{return display('Тест боевого движка не пройден. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);}
  const names={agency:'Явный выбор боевого действия',pause:'Пауза и остановка перед решением',attack:'Расчёт условной атаки и повреждения',defense:'Защита и уклонение',resources:'Выносливость, энергия и ограничения мира',npc:'Самостоятельный выбор противника',physiology:'Условное состояние и ограничения действий',outcome:'Победа, поражение и ничья',retreat:'Отступление и сдача',recovery:'Отдых и ограниченный ресурс восстановления',memory:'Память события и скрытые параметры',isolation:'Изоляция теста'};
  const report=Object.entries(result.checks).map(([k,v])=>(v?'✅ ':'❌ ')+names[k]).join('\n');
  return display(header('ПРОВЕРКА БОЕВОГО ДВИЖКА')+'Искусственные персонажи. Условные игровые параметры, не медицинская симуляция.\n\n'+report+'\n\nТест не сохраняется. Игровая память и анкета не изменены. История не запущена.',[['Проверка движка','diagnostics'],...BACK]);
 }
 if(a==='compatibility'){
  const p=preflight(s.profile),r=s.compatibilityReview;
  const generated=p.generatedReview?'\n\nОригинальный пакет: '+({compatible:'структурная совместимость подтверждена',needs_confirmation:'нужны уточнения и подтверждение',blocked:'обнаружен конфликт'}[p.generatedReview.status]||'не проверен')+'. Это не разрешение запуска.':'';
  const hints=r?.input===reviewInput(s.profile)&&Array.isArray(r.flags)?'\n\nРекомендации ИИ (не проверенный канон):\n'+(reviewLabels(r.flags).join('\n')||'Дополнительные вопросы не найдены; это не подтверждение совместимости.'):'';
  return display(header('СОВМЕСТИМОСТЬ')+(p.issues.length?'⛔ Обнаружены блокирующие условия:\n'+p.issues.join('\n'):'Обязательные поля заполнены. Полная совместимость ещё не подтверждена.')+'\n\n'+p.questions.join('\n')+generated+hints+'\n\nИстория не запущена.',[...(!p.issues.length?[['Проверка ИИ','ai_review_offer']]:[]),['Профиль','profile'],['Изменить анкету','edit_profile'],...BACK]);
 }
 if(a==='ai_review_offer')return display('Разрешить отправку только разделов «Мир и появление» и «Способности» в Cloudflare Workers AI для поиска вопросов совместимости? Не передаются идентификатор, токен, память, биография и другие разделы. Не вводи реальные личные данные в эти поля. Результат рекомендательный, анкету и историю не изменяет.',[['Разрешить эту проверку','ai_review_run'],['Отмена','compatibility']]);
 if(a==='ai_review_run'){
  if(preflight(s.profile).issues.length)return display('Сначала устрани блокирующие условия.',[['Совместимость','compatibility']]);
  if(s.lastAIReviewAt&&Date.now()-s.lastAIReviewAt<60000)return display('Повторная проверка доступна через минуту.',[['Совместимость','compatibility']]);
  if(!await change({...s,lastAIReviewAt:Date.now()}))return;
  let flags;try{flags=await advisoryAI(env.AI,s.profile)}catch(e){return display(aiFailureText(e.reason)+' Анкета и история не изменены.',[['Совместимость','compatibility']]);}
  if(!await change({...row.s,compatibilityReview:{input:reviewInput(s.profile),flags,at:new Date().toISOString()}}))return;
  return display(header('РЕКОМЕНДАЦИИ ИИ')+(reviewLabels(flags).join('\n')||'Дополнительные вопросы не найдены.')+'\nРезультат не подтверждает канон, не назначает способности и не запускает историю.',[['Совместимость','compatibility'],...BACK]);
 }
 if(['status','skills','inventory','equipment','time','location','pause','skip'].includes(a)){
  const p=sheet(s.profile),show=v=>v||'Не указано',items=v=>v.length?v.join('\n'):'Не указано — не означает отсутствие.';
  const panels={
   status:['СОСТОЯНИЕ','Анкета: '+(s.confirmed?'подтверждённый черновик':'черновик')+'\nМир: '+show(p.world)+'\n'+Object.entries(p.attributes).map(([k,v])=>k+': '+show(v)).join('\n')+'\nЗдоровье: не определено\nИгровое время: не запущено'],
   skills:['СПОСОБНОСТИ','Заявленные способности:\n'+items(p.abilities)+'\nЭнергия: '+items(p.energy)+'\nПотенциал: '+show(p.potential)+'\nОграничения: '+show(p.limits)+'\nИсходный раздел: '+show(p.rawAbilities)+'\nНи одна способность ещё не назначена в мире.'],
   inventory:['ИНВЕНТАРЬ','Заявленный стартовый инвентарь:\n'+items(p.inventory)+'\nФактический инвентарь ещё не создан.'],
   equipment:['СНАРЯЖЕНИЕ','Заявленное стартовое снаряжение:\n'+items(p.equipment)+'\nФактическое снаряжение ещё не создано.'],
   time:['ВРЕМЯ','Игровое время не запущено. Между сообщениями время не проходит.'],
   location:['МЕСТОПОЛОЖЕНИЕ','Мир анкеты: '+show(p.world)+'\nФактическое местоположение ещё не определено.'],
   pause:['ПАУЗА','История не запущена.'],
   skip:['ВРЕМЯ','Нет активной истории; временной скачок невозможен.']
  };
  return display(header(panels[a][0])+panels[a][1],[['Профиль','profile'],['Совместимость','compatibility'],...BACK]);
 }
 if(a==='releases')return display(REPO+'/tree/main/releases',BACK);
 if(command&&COMMANDS.includes(command.slice(1)))return display('Команда пока недоступна в Telegram-версии. История не запущена.',BACK);
 return display('Открой /menu или /new. История не запущена.',BACK);
}

export async function notifyReleases(env,telegram,{release=RELEASE,channel=buildChannel,verifyPackage=verifiedInstalled}={}){
 if(!env.TELEGRAM_BOT_TOKEN||!validVersion(channel.version)||!await verifyPackage())return;
 // Nothing to announce in the initial release; avoid recurring scans.
 if(channel.version===release.version&&!release.transitions.length)return;
 await env.DB.prepare(CREATE).run();
 const target=channel.version;
 const {results}=await env.DB.prepare("SELECT telegram_id, rev, state FROM mlw_players_v1 WHERE json_extract(state,'$.releaseNotifications')=1 AND json_extract(state,'$.sourceConsent')=1 AND json_extract(state,'$.engine')<>? AND COALESCE(json_extract(state,'$.notifiedVersion'),'')<>? ORDER BY telegram_id LIMIT 20").bind('V'+target,target).all();
 for(const item of results){
  const s=JSON.parse(item.state);
  const current=s.engine?.replace(/^V/,'');
  if(!validVersion(current)||compareVersions(current,target)>=0||!s.consentAt)continue;
  const claim=await persist(env.DB,item.telegram_id,{rev:Number(item.rev),s},{...s,notifiedVersion:target});
  if(!claim)continue;
  // Claim before sending: avoid duplicate delivery on retries or overlapping cron ticks.
  const freshRow=await get(env.DB,item.telegram_id);
  if(!freshRow?.s.releaseNotifications||!freshRow.s.sourceConsent||freshRow.s.session!==s.session)continue;
  try{await telegram(env,'sendMessage',{chat_id:Number(item.telegram_id),text:'🌌 MULTIVERSE LIVING WORLD\nНовая версия Stable: V'+target+'. '+(target===release.version?'Открой /update, чтобы проверить доступный перенос.':'Telegram-адаптер ещё не готов к переходу.')+' История не запущена.'});}catch{/* next interaction still shows the available update; no repeated push */}
 }
}
