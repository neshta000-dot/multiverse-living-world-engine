import {serverSave} from './server-save.js';
import {generateWorld,compileWorld} from './worlds.js';
import {newMemory,records} from './memory.js';
const fixture=()=>({storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:42,genre:'fantasy',era:'late',timeline:'canonical'}))});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rejected=async f=>{try{await f();return false}catch{return true}};
export async function serverSaveDiagnostics(db){
 const id='test-'+crypto.randomUUID(),other='test-'+crypto.randomUUID(),store=serverSave(db);
 const s=fixture(),initial=JSON.stringify(s);let result,cleanup=false;
 await store.init();await store.cleanup();
 try{
  const created=await store.create(id,s),separate=await store.create(other,s);
  const otherTurn=await store.commit(other,0,10,{kind:'wait',minutes:7}),otherBefore=await store.read(other);
  const first=await store.commit(id,0,10,{kind:'wait',minutes:1});
  const accepted=await serverSave(db).read(id); // new repository instance, actual SQL read
  const duplicate=await store.commit(id,0,10,{kind:'wait',minutes:50});
  const older=await store.commit(id,1,9,{kind:'wait',minutes:50});
  const stale=await store.commit(id,0,11,{kind:'wait',minutes:50});
  const beforeRace=await store.read(id);
  const race=await Promise.all([store.commit(id,1,11,{kind:'wait',minutes:2}),store.commit(id,1,12,{kind:'wait',minutes:3})]);
  const winner=await serverSave(db).read(id);
  const invalid=await rejected(()=>store.commit(id,2,13,{kind:'move',destination:'unavailable'}));
  const afterInvalid=await store.read(id);
  const paused=await store.commit(id,2,14,{kind:'pause'});
  // Test corruption on exact disposable ID; never performed on a real save.
  await db.prepare('UPDATE mlw_save_diagnostics_v1 SET current=? WHERE test_id=?').bind('CORRUPTED',id).run();
  const corrupt=await rejected(()=>store.read(id)),refused=await rejected(()=>store.recover(id,{revision:2,request:15,confirmed:false}));
  const recovered=await store.recover(id,{revision:2,request:15,confirmed:true}),loaded=await serverSave(db).read(id);
  const retry=await store.commit(id,3,12,{kind:'wait',minutes:50});
  const continued=await store.commit(id,3,16,{kind:'wait',minutes:5}),last=await serverSave(db).read(id);
  // Tamper the backup itself; recovery must fail rather than overwrite current.
  await db.prepare('UPDATE mlw_save_diagnostics_v1 SET previous=? WHERE test_id=?').bind('CORRUPTED BACKUP',id).run();
  const corruptBackup=await rejected(()=>store.recover(id,{revision:4,request:17,confirmed:true}));
  const unchanged=await store.read(id),isolated=await store.read(other);
  result={checks:{
   create:created&&separate&&accepted.revision===1,
   autosave:first.status==='committed'&&accepted.state.simulation.minute===1,
   read:same(accepted,beforeRace),
   duplicate:duplicate.status==='duplicate'&&duplicate.response===first.response,
   stale:stale.status==='stale'&&older.status==='stale',
   atomic:race.filter(x=>x.status==='committed').length===1&&winner.revision===2&&winner.state.simulation.turn===2,
   rollback:invalid&&same(winner,afterInvalid),
   pause:paused.status==='unchanged'&&paused.revision===2,
   checkpoint:winner.state.memory.checkpoints.length>0&&winner.state.memory.checkpoints.every(x=>x.complete),
   corrupt,consent:refused,
   recover:recovered.status==='restored'&&loaded.revision===3&&same(loaded.state,accepted.state),
   replay:retry.status==='stale'&&continued.status==='committed'&&last.state.simulation.minute===6&&last.revision===4,
   backup:corruptBackup&&same(unchanged,last),
   memory:records(last.state.memory).some(x=>x.id==='event-story-workshop-open')&&last.state.memory.significant_turns===last.state.simulation.turn,
   isolation:otherTurn.status==='committed'&&otherBefore.state.simulation.minute===7&&same(isolated,otherBefore)&&JSON.stringify(s)===initial
  }};
 }finally{
  const a=await store.remove(id),survivor=await store.inspect(other);
  const b=await store.remove(other);
  cleanup=a&&b&&survivor?.readable===true;
 }
 return {...result,checks:{...result.checks,cleanup}};
}

// Explicit separate production-binding diagnostic. No player table, AI,
// personal story or existing sandbox row is read or modified.
export async function largeSaveDiagnostics(db){
 const store=serverSave(db),id='test-'+crypto.randomUUID();
 const s=fixture();
 s.memory.archive.push({summary:'Synthetic capacity diagnostic',records:Array.from({length:250},(_,i)=>({id:'capacity-event-'+i,version:1,game_time:'День 1 00:00',text:'Событие 🧪 '.repeat(230),status:'observed',visibility:'player',refs:i?['capacity-event-'+(i-1)]:[],kind:'world'}))});
 await store.init();await store.cleanup();
 let result,cleanup=false;
 try{
  const created=await store.create(id,s);
  const head=await db.prepare('SELECT current FROM mlw_save_diagnostics_v1 WHERE test_id=?').bind(id).first();
  const manifest=JSON.parse(head.current);
  const loaded=await store.read(id);
  const committed=await store.commit(id,0,10,{kind:'observe'});
  const fresh=await store.read(id);
  const duplicate=await store.commit(id,0,10,{kind:'wait',minutes:10});
  const restored=await store.recover(id,{revision:1,request:11,confirmed:true});
  const recovered=await store.read(id);
  result={checks:{
   parts:created&&manifest.format==='mlw-synthetic-parts-v1'&&manifest.bytes>700000&&manifest.count>1,
   read:same(loaded.state,s),
   commit:committed.status==='committed'&&fresh.state.simulation.turn===1&&same(fresh.state.memory.archive[0],s.memory.archive[0]),
   duplicate:duplicate.status==='duplicate'&&duplicate.response===committed.response,
   recover:restored.status==='restored'&&same(recovered.state,s)
  },bytes:manifest.bytes,parts:manifest.count};
 }finally{
  const removed=await store.remove(id);
  const remaining=await db.prepare('SELECT COUNT(*) AS n FROM mlw_save_diagnostic_parts_v1 WHERE test_id=?').bind(id).first();
  cleanup=removed&&remaining.n===0;
 }
 return {...result,checks:{...result.checks,cleanup}};
}

// Explicit isolated archive-store diagnostic. Use a smaller artificial
// threshold on this disposable repository only; production sandbox keeps its
// normal threshold. This avoids a multi-megabyte stress run on every click.
export async function archiveDiagnostics(db){
 const store=serverSave(db,{archiveThreshold:1}),id='test-'+crypto.randomUUID(),s=fixture();
 const entry=(i,text)=>({id:'archive-probe-'+i,version:1,game_time:'День 1 00:00',text,status:'observed',visibility:'player',refs:i?['archive-probe-'+(i-1)]:[],kind:'world'});
 s.memory.archive=[{summary:'Synthetic archive probe',records:Array.from({length:160},(_,i)=>entry(i,'Событие 🧪 '.repeat(100)))}];
 s.memory.recent=Array.from({length:24},(_,i)=>entry(160+i,'Synthetic recent '+i));
 const head=async()=>JSON.parse((await db.prepare('SELECT current FROM mlw_save_diagnostics_v1 WHERE test_id=?').bind(id).first()).current);
 await store.init();await store.cleanup();
 let result,cleanup=false;
 try{
  const created=await store.create(id,s),before=await head(),loaded=await store.read(id);
  const first=await store.commit(id,0,10,{kind:'observe'}),after=await head(),saved=await store.read(id);
  const duplicate=await store.commit(id,0,10,{kind:'wait',minutes:10});
  const restored=await store.recover(id,{revision:1,request:11,confirmed:true}),back=await head(),recovered=await store.read(id);
  result={bytes:before.archive.bytes,pages:before.archive.pages,checks:{
   separated:created&&before.state.memory.archive.length===0&&before.archive.pages>1,
   exact:same(loaded.state,s),
   incremental:first.status==='committed'&&after.archive.pages>before.archive.pages&&after.archive.pages-before.archive.pages<=2&&same(saved.state.memory.archive[0],s.memory.archive[0]),
   duplicate:duplicate.status==='duplicate'&&duplicate.response===first.response,
   restore:restored.status==='restored'&&back.archive.root===before.archive.root&&same(recovered.state,s)
  }};
 }finally{
  const removed=await store.remove(id),remaining=await db.prepare('SELECT COUNT(*) n FROM mlw_save_diagnostic_archive_v1 WHERE test_id=?').bind(id).first();
  cleanup=removed&&remaining.n===0;
 }
 return {...result,checks:{...result.checks,cleanup}};
}

// Selective archive lookup checks actual D1 reads, not just an in-memory filter.
export async function selectiveMemoryDiagnostics(db){
 const store=serverSave(db,{archiveThreshold:1}),id='test-'+crypto.randomUUID(),s=fixture(),table='mlw_save_diagnostic_archive_v1';
 const entry=(i,text,visibility='player',version=1)=>({id:'lookup-'+i,version,game_time:'День 1 00:00',text,status:'observed',visibility,refs:[],kind:'event'});
 const old=entry(0,'Первое искусственное событие 🧪'),latest=entry(0,'Подтверждённая новая версия', 'player',2);
 s.memory.archive=[{summary:'Synthetic lookup',records:[old,...Array.from({length:420},(_,i)=>entry(i+1,'Синтетическая запись 🧪 '.repeat(70))),entry(421,'Скрытый факт','hidden'),latest]}];
 s.memory.recent=Array.from({length:24},(_,i)=>entry(422+i,'Синтетический недавний факт'));
 s.memory.npc_memory['probe-npc']={known_record_ids:['lookup-0','lookup-421'],last_interaction:null,obligations:[]};
 await store.init();await store.cleanup();let result,cleanup=false;
 try{
  const created=await store.create(id,s);
  const head=async()=>JSON.parse((await db.prepare('SELECT current FROM mlw_save_diagnostics_v1 WHERE test_id=?').bind(id).first()).current);
  const before=await head(),q=[{id:'lookup-0',version:1},{id:'lookup-0'},{id:'lookup-421'},{id:'lookup-1'}];
  const selected=await store.selectMemory(id,q,{npcId:'probe-npc'});
  const first=await store.commit(id,0,10,{kind:'observe'}),after=await head();
  const added=await store.selectMemory(id,[{id:'lookup-422'}]);
  const recovered=await store.recover(id,{revision:1,request:11,confirmed:true}),restored=await head();
  const selectedAgain=await store.selectMemory(id,q,{npcId:'probe-npc'});
  // Corrupt the index of a disposable row. Canonical bodies remain untouched.
  await db.prepare('UPDATE '+table+' SET data=? WHERE test_id=? AND hash=?').bind('DAMAGED INDEX',id,before.archive.index.root).run();
  const corrupt=await rejected(()=>store.selectMemory(id,q,{npcId:'probe-npc'}));
  const exact=await store.read(id);
  result={totalPages:before.archive.pages,loadedPages:selected.stats.dataPages,indexPages:selected.stats.indexPages,checks:{
   selective:created&&selected.stats.legacyPages===0&&selected.stats.dataPages>0&&selected.stats.dataPages<before.archive.pages,
   versions:same(selected.records.slice(0,2),[old,latest]),
   privacy:selected.records[2]===null&&selected.records[3]===null,
   append:first.status==='committed'&&after.archive.index.root!==before.archive.index.root&&same(added.records[0],s.memory.recent[0]),
   restore:recovered.status==='restored'&&restored.archive.index.root===before.archive.index.root&&same(selectedAgain.records,selected.records),
   corrupt:corrupt&&same(exact.state,s)
  }};
 }finally{
  const removed=await store.remove(id),remaining=await db.prepare('SELECT COUNT(*) n FROM '+table+' WHERE test_id=?').bind(id).first();
  cleanup=removed&&remaining.n===0;
 }
 return {...result,checks:{...result.checks,cleanup}};
}

// Exercise true game commits and the independent copy in a fresh isolated
// ID. No existing sandbox, player profile or AI provider is accessed.
export async function resilienceDiagnostics(db){
 const id='test-'+crypto.randomUUID(),store=serverSave(db,{archiveThreshold:1}),s=fixture();
 const entry=(i,text)=>({id:'resilience-'+i,version:1,game_time:'День 1 00:00',text,status:'observed',visibility:'player',refs:i?['resilience-'+(i-1)]:[],kind:'world'});
 s.memory.archive=[{summary:'Synthetic resilience',records:Array.from({length:440},(_,i)=>entry(i,'Синтетическое событие 🧪 '.repeat(70)))}];
 s.memory.recent=Array.from({length:24},(_,i)=>entry(440+i,'Недавняя запись'));
 s.memory.npc_memory.n1={known_record_ids:['resilience-0'],last_interaction:null,obligations:[]};
 const main='mlw_save_diagnostics_v1',archive='mlw_save_diagnostic_archive_v1',backup='mlw_save_diagnostic_disaster_v1',backupArchive='mlw_save_diagnostic_disaster_archive_v1',backupParts='mlw_save_diagnostic_disaster_parts_v1';
 const head=async()=>JSON.parse((await db.prepare('SELECT current FROM '+main+' WHERE test_id=?').bind(id).first()).current);
 await store.init();await store.cleanup();let result,cleanup=false;
 try{
  const created=await store.create(id,s),before=await head(),first=await store.commit(id,0,10,{kind:'observe'}),saved=await store.read(id),after=await head();
  const copy=await db.prepare('SELECT revision FROM '+backup+' WHERE test_id=?').bind(id).first();
  // Damage all primary event bodies (including shared ancestors), then
  // remove the primary snapshot. The independent rows must survive.
  await db.prepare('DELETE FROM '+archive+' WHERE test_id=?').bind(id).run();
  const damaged=await rejected(()=>store.read(id)),audit=await store.inspect(id);
  const denied=await rejected(()=>store.recoverDisaster(id,{revision:1,request:11,confirmed:false}));
  const restore=await store.recoverDisaster(id,{revision:1,request:11,confirmed:true}),recovered=await store.read(id);
  await db.prepare('DELETE FROM '+main+' WHERE test_id=?').bind(id).run();
  const missing=await store.inspect(id),again=await store.recoverDisaster(id,{revision:2,request:12,confirmed:true}),recoveredAgain=await store.read(id);
  const duplicate=await store.commit(id,2,12,{kind:'wait',minutes:100});
  const continued=await store.commit(id,3,13,{kind:'wait',minutes:1});
  result={totalPages:before.archive.pages,loadedPages:first.projection?.dataPages??before.archive.pages,indexPages:first.projection?.indexPages??0,checks:{
   projection:created&&first.status==='committed'&&!!first.projection&&first.projection.dataPages<before.archive.pages&&saved.state.simulation.turn===1,
   exact:same(saved.state.memory.archive[0],s.memory.archive[0])&&after.archive.groups>before.archive.groups,
   independent:copy?.revision===1&&damaged&&audit.disaster,
   confirmation:denied,
   restore:restore.status==='restored'&&same(recovered.state,saved.state),
   missing:missing.disaster&&again.status==='restored'&&same(recoveredAgain.state,saved.state),
   continue:duplicate.status==='duplicate'&&continued.status==='committed'&&(await store.read(id)).state.simulation.turn===2
  }};
 }finally{
  const removed=await store.remove(id);
  const counts=await Promise.all([archive,backup,backupArchive,backupParts].map(t=>db.prepare('SELECT COUNT(*) n FROM '+t+' WHERE test_id=?').bind(id).first()));
  cleanup=removed&&counts.every(x=>x.n===0);
 }
 return {...result,checks:{...result.checks,cleanup}};
}
