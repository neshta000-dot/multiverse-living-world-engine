// Synthetic-only scheduled backup evidence and isolated cloud recovery drill.
import {externalBackup,externalFixture,scheduledExternalBackup} from './external-backup.js';
import {serverSave} from './server-save.js';
const SLOT=15*60*1000,DAY=24*60*60*1000,WINDOW=7*DAY;
const HEALTH='mlw_external_health_v1',MARKER='mlw_recovery_marker_v1',MARK='mlw-synthetic-recovery-v1';
const diagnosticTables=['mlw_save_diagnostics_v1','mlw_save_diagnostic_parts_v1','mlw_save_diagnostic_archive_v1','mlw_save_diagnostic_disaster_v1','mlw_save_diagnostic_disaster_parts_v1','mlw_save_diagnostic_disaster_archive_v1','mlw_independent_mirror_v1','mlw_independent_mirror_parts_v1'];
const ensure=(v,m)=>{if(!v)throw Error(m)};
const initHealth=db=>db.prepare('CREATE TABLE IF NOT EXISTS '+HEALTH+' (slot INTEGER PRIMARY KEY, finished INTEGER NOT NULL, status TEXT NOT NULL, revision INTEGER, attempts INTEGER NOT NULL, failures INTEGER NOT NULL, ok INTEGER NOT NULL)').run();
const schema=async db=>(await db.prepare("SELECT name,type FROM sqlite_master WHERE substr(name,1,7)<>'sqlite_' AND name<>'_cf_KV' ORDER BY name").all()).results;
const good=status=>['backed-up','unchanged','restored'].includes(status);

// Only the Worker scheduled entry calls this; user diagnostics never
// manufacture cron evidence. Repeated delivery of a slot is counted once,
// with attempts/failures retained; a verified success cannot be erased.
export async function monitoredExternalBackup(env,scheduledTime,now=()=>Date.now()){
 if(env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||!env.BACKUP_BUCKET)return {status:'disabled'};
 ensure(Number.isSafeInteger(scheduledTime)&&scheduledTime>=0&&Math.abs(now()-scheduledTime)<=WINDOW,'Invalid scheduled time');
 const slot=Math.floor(scheduledTime/SLOT)*SLOT;
 await initHealth(env.DB);
 let result,error;
 try{result=await scheduledExternalBackup(env)}catch(e){error=e;result={status:'error'}}
 const finished=now(),ok=good(result.status)?1:0;
 await env.DB.batch([
  env.DB.prepare('INSERT INTO '+HEALTH+' (slot,finished,status,revision,attempts,failures,ok) VALUES (?,?,?,?,1,?,?) ON CONFLICT(slot) DO UPDATE SET finished=MAX(finished,excluded.finished),status=CASE WHEN excluded.ok>=ok THEN excluded.status ELSE status END,revision=CASE WHEN excluded.ok>=ok THEN excluded.revision ELSE revision END,attempts=attempts+1,failures=failures+excluded.failures,ok=MAX(ok,excluded.ok)').bind(slot,finished,result.status,result.revision??null,1-ok,ok),
  env.DB.prepare('DELETE FROM '+HEALTH+' WHERE slot<?').bind(Math.floor(finished/SLOT)*SLOT-WINDOW)
 ]);
 if(error)throw error;
 if(!ok){const failure=Error('Synthetic backup not verified: '+result.status);failure.recoveryRequired=result.status==='recovery-required';throw failure;}
 return result;
}
// Completed slots only. Report gaps, not guessed causes. A current slot
// can still be running; it never counts toward the required 96 intervals.
function summarize(rows,start,end){
 const completed=rows.filter(r=>r.slot>=start&&r.slot<=end),bySlot=new Map(completed.map(r=>[r.slot,r]));
 const missingSlots=[],failedSlots=[],retrySlots=[];
 for(let slot=start;slot<=end;slot+=SLOT){
  const row=bySlot.get(slot);
  if(!row)missingSlots.push(slot);
  else{if(row.ok!==1)failedSlots.push(slot);if(row.failures>0)retrySlots.push(slot);}
 }
 const expected=Math.max(0,(end-start)/SLOT+1),successful=completed.filter(r=>r.ok===1).length;
 return {observed:completed.length,expected,missing:missingSlots.length,successful,failed:failedSlots.length,
  attemptFailures:completed.reduce((n,r)=>n+r.failures,0),hours:expected*SLOT/3600000,missingSlots,failedSlots,retrySlots};
}
export async function backupHealth(env,now=Date.now()){
 if(env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||!env.BACKUP_BUCKET)return {status:'disabled'};
 const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(HEALTH).first();
 if(!exists)return {status:'waiting'};
 const current=Math.floor(now/SLOT)*SLOT,end=current-SLOT,lower=end-WINDOW+SLOT;
 const rows=(await env.DB.prepare('SELECT slot,finished,status,revision,attempts,failures,ok FROM '+HEALTH+' WHERE slot>=? AND slot<=? ORDER BY slot').bind(lower,current).all()).results;
 if(!rows.length)return {status:'waiting'};
 const first=rows[0].slot,last=rows.at(-1),all=summarize(rows,first,end);
 const day=summarize(rows,Math.max(first,end-DAY+SLOT),end);
 const fresh=!!last.ok&&last.finished<=now&&now-last.finished<=2*SLOT;
 const ready24=day.expected===96&&day.missing===0&&day.failed===0&&day.attemptFailures===0&&fresh
  &&!(last.slot===current&&last.failures>0);
 return {status:'observed',first,last:last.slot,lastFinished:last.finished,lastStatus:last.status,revision:last.revision,
  ...all,day,fresh,ready24,lastCompletedMissing:first<=end&&!rows.some(r=>r.slot===end),currentAttemptFailures:last.slot===current?last.failures:0};
}

// Never fabricate prior cron deliveries. Retry the same actual slot once;
// a recovery decision is deliberately not a transient error.
export async function retryScheduledBackup(operation,{wait=()=>new Promise(resolve=>setTimeout(resolve,1000))}={}){
 try{return await operation()}catch(error){
  if(error?.recoveryRequired)throw error;
  await wait();
  return operation();
 }
}

// Optional owner-only operational notifications. Claim a six-hour window
// before sending to bound duplicate alerts even if delivery is ambiguous.
const ALERTS='mlw_backup_alert_v1',ALERT_WINDOW=6*60*60*1000;
export async function alertBackupIssue(env,telegram,scheduledTime,issues){
 if(env.MLW_BACKUP_ALERTS!=='enabled'||env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||!env.TELEGRAM_BOT_TOKEN
  ||typeof env.MLW_ADMIN_CHAT_ID!=='string'||!/^[1-9][0-9]{0,15}$/.test(env.MLW_ADMIN_CHAT_ID)||!issues.length)return false;
 const labels={external:'Резервная копия R2 не подтверждена',mirror:'Версии R2 / независимая копия не подтверждены',gap:'Нет записи о предыдущем плановом интервале',retry:'Была ошибка попытки резервирования в текущем интервале',health:'Журнал резервирования недоступен'};
 const messages=[...new Set(issues)].map(k=>labels[k]).filter(Boolean);
 if(!messages.length)return false;
 const slot=Math.floor(scheduledTime/ALERT_WINDOW)*ALERT_WINDOW;
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS '+ALERTS+' (slot INTEGER PRIMARY KEY)').run();
 const claim=await env.DB.prepare('INSERT OR IGNORE INTO '+ALERTS+' (slot) VALUES (?)').bind(slot).run();
 if(claim.meta.changes!==1)return false;
 await env.DB.prepare('DELETE FROM '+ALERTS+' WHERE slot<?').bind(slot-WINDOW).run();
 await telegram(env,'sendMessage',{chat_id:env.MLW_ADMIN_CHAT_ID,text:'⚠️ MULTIVERSE LIVING WORLD — синтетическое резервирование\n'+messages.join('\n')+'\nПроверить: /admin → Проверка игрового движка.\nЛичная история не затронута.'});
 return true;
}

// Refuse any database containing non-diagnostic application objects,
// including the primary health table. Mark only an initially empty target;
// never trust a binding name alone, and never DROP a database or table.
export async function isolatedTarget(env,{readOnly=false}={}){
 ensure(env.RECOVERY_DB&&env.RECOVERY_DB!==env.DB&&(readOnly||env.DB),'Separate recovery binding required');
 // The sentinel exists on the source before reading target schema, so
 // even two handles pointing to one physical DB fail the allowlist.
 if(!readOnly)await initHealth(env.DB);
 const target=env.RECOVERY_DB,tables=await schema(target);
 ensure(tables.every(r=>r.type==='table'&&[MARKER,...diagnosticTables].includes(r.name)),'Recovery DB is not isolated');
 if(!tables.some(r=>r.name===MARKER)){
  ensure(tables.length===0,'Recovery DB must initially be empty');
  if(readOnly)return null;
  await target.prepare('CREATE TABLE IF NOT EXISTS '+MARKER+' (id INTEGER PRIMARY KEY CHECK(id=1), purpose TEXT NOT NULL)').run();
  await target.prepare('INSERT OR IGNORE INTO '+MARKER+' (id,purpose) VALUES (1,?)').bind(MARK).run();
 }
 const marker=await target.prepare('SELECT purpose FROM '+MARKER+' WHERE id=1').first();
 ensure(marker?.purpose===MARK,'Invalid recovery marker');
 ensure((await schema(target)).every(r=>r.type==='table'&&[MARKER,...diagnosticTables].includes(r.name)),'Recovery DB is not isolated');
 return target;
}
export async function separateRecoveryDiagnostics(env){
 ensure(env.MLW_EXTERNAL_SYNTHETIC==='enabled'&&env.BACKUP_BUCKET,'R2 disabled');
 const target=await isolatedTarget(env),source=serverSave(env.DB,{archiveThreshold:1}),dest=serverSave(target,{archiveThreshold:1}),external=externalBackup(env.BACKUP_BUCKET),id='test-'+crypto.randomUUID();
 await source.init();await dest.init();
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 let created=false,checks;
 try{
  ensure(await source.inspect(id)===null&&await dest.inspect(id)===null&&!await external.read(id),'Diagnostic ID collision');
  created=await source.create(id,externalFixture());ensure(created,'Source fixture not created');
  ensure((await source.commit(id,0,10,{kind:'observe'})).status==='committed','Source turn failed');
  const original=await source.exportExternal(id),written=await external.sync(env.DB,id),copy=await external.read(id);
  ensure(written.status==='backed-up'&&same(copy.snapshot,original),'External backup not verified');
  const lost=await source.remove(id)&&await source.inspect(id)===null;
  const empty=await dest.inspect(id)===null;
  let refused=false;try{await external.restore(target,id,{confirmed:true,revision:copy.snapshot.revision,checksum:'wrong'})}catch{refused=true}
  await external.restore(target,id,{confirmed:true,revision:copy.snapshot.revision,checksum:copy.checksum});
  const exact=same(await dest.exportExternal(id),original);
  const duplicate=await dest.commit(id,0,10,{kind:'wait',minutes:50});
  const next=await dest.commit(id,1,11,{kind:'wait',minutes:1});
  checks={isolated:true,backup:true,lost,empty,confirmation:refused,exact,continued:duplicate.status==='duplicate'&&next.status==='committed',sourceAbsent:await source.inspect(id)===null};
 }finally{
  if(created){
   const cleanup=await Promise.allSettled([source.remove(id),dest.remove(id),external.removeDiagnostic(id)]);
   ensure(cleanup.every(r=>r.status==='fulfilled'&&r.value===true),'Diagnostic cleanup incomplete');
  }
 }
 return {...checks,cleanup:true};
}
