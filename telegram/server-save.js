// Server-save prototype for isolated synthetic game sessions only.
// Small snapshots remain inline; larger snapshots use immutable UTF-8 parts.
// One conditional SQL update and all associated part writes commit atomically.
// Sandbox writes only read the player table for authorization.
import {simulateTurn,gameTime} from './simulation.js';
import {renderScene,sceneFacts} from './narrative.js';
import {renderContextScene,validNarrationContext} from './story-render.js';
import {sandboxAITurn,storyPhraseOptions} from './sandbox-ai.js';
import {runTextSequence} from './sequence.js';
import {records,recordKeys,markCheckpoint} from './memory.js';
import {SANDBOX_ARCHIVE,DIAGNOSTIC_ARCHIVE,archiveSchema,appendArchive,readArchive,validateArchiveRef,selectArchive,projectArchive,verifyArchiveIndex} from './archive-store.js';
const INLINE_MAX=700000, PART_BYTES=256000, ARCHIVE_THRESHOLD=4*1024*1024;
// Operational bound for working snapshots, not the independent archive. Never discard records to meet it.
// At most 33 part inserts in one batch; no individual value exceeds 256 KB.
const MAX=8*1024*1024, WRITE_MAX=MAX-4096;
const FORMAT='mlw-synthetic-parts-v1';
export const SANDBOX_PARTS='mlw_sandbox_parts_v1';
const DIAGNOSTIC_PARTS='mlw_save_diagnostic_parts_v1';
export const SANDBOX_BACKUP='mlw_sandbox_disaster_v1';
export const SANDBOX_BACKUP_PARTS='mlw_sandbox_disaster_parts_v1';
export const SANDBOX_BACKUP_ARCHIVE='mlw_sandbox_disaster_archive_v1';
class SnapshotCapacityError extends Error{constructor(){super('Snapshot capacity limit');}}
const isManifest=s=>typeof s==='string'&&s.startsWith('{"format":"'+FORMAT+'"');
export const SANDBOX_TABLE='mlw_sandbox_v1';
export const MODE_TABLE='mlw_sandbox_text_v1';
const createTable=TABLE=>'CREATE TABLE IF NOT EXISTS '+TABLE+' (test_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_request INTEGER NOT NULL, current TEXT NOT NULL, checksum TEXT NOT NULL, previous TEXT, previous_checksum TEXT, touched INTEGER NOT NULL)';
const ensure=(v,m='Invalid synthetic snapshot')=>{if(!v)throw Error(m)};
const idOk=id=>typeof id==='string'&&/^test-[a-f0-9-]{36}$/.test(id);
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const enc=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const createParts=table=>'CREATE TABLE IF NOT EXISTS '+table+' (test_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, manifest TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(test_id,snapshot_id,part))';
const digest=async(id,payload)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(id+'\n'+payload))),x=>x.toString(16).padStart(2,'0')).join('');
function validate(s){
 ensure(s?.story_id==='synthetic-server-save'&&s.storyStatus==='active'&&s.consentAt==='synthetic'&&s.confirmed===true);
 simulateTurn(s,{kind:'menu'});
 const w=s.simulation,m=s.memory,all=recordKeys(m);
 ensure(w.turn===m.significant_turns&&(!w.turn||m.working.phase==='active'&&m.working.game_time===gameTime(w.minute)&&m.working.scene_id===w.location));
 const ids=new Set(all.map(r=>r.id));
 ensure(new Set(all.map(r=>r.id+'@'+r.version)).size===all.length&&records(m).every(r=>r.refs.every(id=>ids.has(id)))&&Object.values(m.npc_memory).every(n=>n.known_record_ids.every(id=>ids.has(id))));
 ensure(m.last_checkpoint_turn<=w.turn&&m.checkpoints.every(c=>c.complete===true&&c.turn<=w.turn));
}
async function pack(id,revision,request,state,response,narration=null,restoring=false,prior=null,archiveThreshold=ARCHIVE_THRESHOLD){
 ensure(idOk(id)&&int(revision)&&int(request,-1)&&typeof response==='string'&&response.length<=4000);
 validate(state);
 ensure(narration===null||validNarrationContext(narration,state),'Invalid narration context');
 const groups=state.memory.archive;
 const projected=!!prior?.projection;
 ensure(projected===!!state.memory.archive_catalog&&projected===!!state.memory.archive_context,'Unexpected projection');
 if(projected)ensure(JSON.stringify(state.memory.archive_catalog)===JSON.stringify(prior.state.memory.archive_catalog)&&JSON.stringify(state.memory.archive_context)===JSON.stringify(prior.state.memory.archive_context),'Projection changed');
 let archive=null,archiveWrites=[],stored=state;
 // Legacy small snapshots stay unchanged. Large archives transition once;
 // after transition add only new groups and reuse the authenticated prefix.
 if(prior?.archiveRef||enc.encode(JSON.stringify(groups)).length>=archiveThreshold){
  const ref=prior?.archiveRef??null,prefix=projected?0:ref?.groups??0;
  ensure(groups.length>=prefix&&(!prefix||JSON.stringify(groups.slice(0,prefix))===JSON.stringify(prior.state.memory.archive)),'Archive prefix changed');
  const added=await appendArchive(id,ref,groups.slice(prefix));
  if(!added)throw new SnapshotCapacityError();
  archive=added.ref;archiveWrites=added.writes;
  stored={...state,memory:{...state.memory,archive:[]}};
  delete stored.memory.archive_context;delete stored.memory.archive_catalog;
 }
 const payload=JSON.stringify({format:'mlw-synthetic-server-v1',revision,request,state:stored,response,...(narration?{narration}:{}),...(archive?{archive}: {})});
 const bytes=enc.encode(payload);
 if(bytes.length>(restoring?MAX:WRITE_MAX))throw new SnapshotCapacityError();
 const checksum=await digest(id,payload);
 if(bytes.length<=INLINE_MAX)return {payload,checksum,parts:[],archiveWrites};
 const parts=[];
 for(let start=0;start<bytes.length;){
  let end=Math.min(start+PART_BYTES,bytes.length);
  // Don't split a UTF-8 sequence. Each database value is valid UTF-8 text.
  while(end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;
  parts.push(decoder.decode(bytes.subarray(start,end)));start=end;
 }
 const snapshot=crypto.randomUUID();
 return {payload:JSON.stringify({format:FORMAT,snapshot,count:parts.length,bytes:bytes.length}),checksum,parts,snapshot,archiveWrites};
}
async function validatePayload(id,payload,checksum,loadArchive,selective=false){
 ensure(typeof payload==='string'&&enc.encode(payload).length<=MAX&&await digest(id,payload)===checksum,'Snapshot checksum mismatch');
 const x=JSON.parse(payload);
 ensure(x.format==='mlw-synthetic-server-v1'&&int(x.revision)&&int(x.request,-1)&&typeof x.response==='string'&&x.response.length<=4000);
 ensure(!Object.hasOwn(x.state?.memory??{},'archive_catalog')&&!Object.hasOwn(x.state?.memory??{},'archive_context'),'Persisted projection forbidden');
 if(x.archive!==undefined){
  validateArchiveRef(x.archive);ensure(Array.isArray(x.state?.memory?.archive)&&x.state.memory.archive.length===0);
  if(!selective)x.state.memory.archive=await loadArchive(x.archive);
  Object.defineProperty(x,'archiveRef',{value:x.archive,enumerable:false});delete x.archive;
 }
 if(selective){
  ensure(x.state?.story_id==='synthetic-server-save'&&x.state.storyStatus==='active'&&x.state.consentAt==='synthetic'&&x.state.confirmed===true&&x.state.memory?.schema_version===1);
 }else{validate(x.state);ensure(x.narration===undefined||validNarrationContext(x.narration,x.state),'Invalid narration context');}
 return x;
}
export function serverSave(db,{owner=null,archiveThreshold=ARCHIVE_THRESHOLD,selectiveTurns=true}={}){
 const TABLE=owner?SANDBOX_TABLE:'mlw_save_diagnostics_v1',PARTS=owner?SANDBOX_PARTS:DIAGNOSTIC_PARTS,ARCHIVE=owner?SANDBOX_ARCHIVE:DIAGNOSTIC_ARCHIVE;
 const BACKUP=owner?SANDBOX_BACKUP:'mlw_save_diagnostic_disaster_v1',BACKUP_PARTS=owner?SANDBOX_BACKUP_PARTS:'mlw_save_diagnostic_disaster_parts_v1',BACKUP_ARCHIVE=owner?SANDBOX_BACKUP_ARCHIVE:'mlw_save_diagnostic_disaster_archive_v1';
 const guard=owner?" AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.consentAt') IS NOT NULL)":"";
 const auth=owner?[owner.id,owner.session]:[];
 const ownerWhere=owner?' WHERE 1=1'+guard:'';

 // Pointer and full payload are bound to the same test ID. A missing,
 // reordered, oversized or tampered part cannot produce a readable snapshot.
 const unpack=async(id,pointer,checksum,selective=false,sourceParts=PARTS,sourceArchive=ARCHIVE)=>{
  if(!isManifest(pointer))return validatePayload(id,pointer,checksum,ref=>readArchive(db,sourceArchive,id,ref),selective);
  ensure(pointer.length<=1024,'Invalid snapshot manifest');
  const m=JSON.parse(pointer);
  ensure(m.format===FORMAT&&Object.keys(m).length===4&&/^[a-f0-9-]{36}$/.test(m.snapshot)&&int(m.count,1)&&m.count<=Math.ceil(MAX/(PART_BYTES-3))&&int(m.bytes,INLINE_MAX+1)&&m.bytes<=MAX,'Invalid snapshot manifest');
  const rows=(await db.prepare('SELECT part,data FROM '+sourceParts+' WHERE test_id=? AND snapshot_id=? AND manifest=? ORDER BY part').bind(id,m.snapshot,pointer).all()).results;
  ensure(rows.length===m.count,'Snapshot parts missing');
  let size=0;
  for(let i=0;i<rows.length;i++){
   const r=rows[i];ensure(r.part===i&&typeof r.data==='string','Invalid snapshot part');
   const n=enc.encode(r.data).length;ensure(n>0&&n<=PART_BYTES,'Invalid snapshot part size');size+=n;
  }
  ensure(size===m.bytes,'Snapshot part size mismatch');
  return validatePayload(id,rows.map(r=>r.data).join(''),checksum,ref=>readArchive(db,sourceArchive,id,ref),selective);
 };
 const garbage=id=>db.prepare('DELETE FROM '+PARTS+' WHERE test_id=? AND NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+PARTS+'.test_id AND (head.current='+PARTS+'.manifest OR head.previous='+PARTS+'.manifest))').bind(id);
 // The compare-and-swap head is written first inside the transaction.
 // Part rows are inserted only for the winning pointer. A failed insert
 // rolls back the head and all part writes. Reclaim only unreferenced parts.
 const persist=async(id,stmt,p,old=null,forceCleanup=false,repair=false,closeRequest=null)=>{
  const writes=p.parts.map((data,i)=>db.prepare('INSERT INTO '+PARTS+' (test_id,snapshot_id,manifest,part,data) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=?)').bind(id,p.snapshot,p.payload,i,data,id,p.payload,p.checksum));
  const archiveWrites=p.archiveWrites.map(page=>db.prepare('INSERT INTO '+ARCHIVE+' (test_id,hash,prev,start,data) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=?) ON CONFLICT(test_id,hash) DO UPDATE SET prev=excluded.prev,start=excluded.start,data=excluded.data WHERE prev<>excluded.prev OR start<>excluded.start OR data<>excluded.data').bind(id,page.hash,page.prev,page.start,page.data,id,p.payload,p.checksum));
  const winner='EXISTS (SELECT 1 FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=?)',winning=[id,p.payload,p.checksum];
  // Separate physical rows in D1, not shared pointers to primary bodies.
  // Initial bootstrap copies the validated existing archive. Later turns
  // copy only the newly emitted pages and the current snapshot parts.
  const hashes=p.archiveWrites.map(x=>x.hash);
  const newPages=hashes.length?' OR a.hash IN ('+hashes.map(()=>'?').join(',')+')':'';
  const mirrorArchive=db.prepare('INSERT OR IGNORE INTO '+BACKUP_ARCHIVE+' (test_id,hash,prev,start,data) SELECT a.test_id,a.hash,a.prev,a.start,a.data FROM '+ARCHIVE+' a WHERE a.test_id=? AND (NOT EXISTS (SELECT 1 FROM '+BACKUP+' b WHERE b.test_id=a.test_id AND b.revision>=?)'+newPages+') AND '+winner).bind(id,old?.revision??-1,...hashes,...winning);
  const mirrorParts=db.prepare('INSERT OR IGNORE INTO '+BACKUP_PARTS+' SELECT * FROM '+PARTS+' WHERE test_id=? AND manifest=? AND '+winner).bind(id,p.payload,...winning);
  const mirrorHead=db.prepare('INSERT INTO '+BACKUP+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT test_id,revision,last_request,current,checksum,NULL,NULL,touched FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=? ON CONFLICT(test_id) DO UPDATE SET revision=excluded.revision,last_request=excluded.last_request,current=excluded.current,checksum=excluded.checksum,touched=excluded.touched').bind(...winning);
  const cleanBackup=db.prepare('DELETE FROM '+BACKUP_PARTS+' WHERE test_id=? AND NOT EXISTS (SELECT 1 FROM '+BACKUP+' b WHERE b.test_id='+BACKUP_PARTS+'.test_id AND b.current='+BACKUP_PARTS+'.manifest)').bind(id);
  const roots=repair?[repair.ref?.root,repair.ref?.index?.root].filter(Boolean):[];
  const repairArchive=roots.map(root=>db.prepare('WITH RECURSIVE chain(h) AS (SELECT ? UNION ALL SELECT a.prev FROM '+BACKUP_ARCHIVE+" a JOIN chain c ON a.hash=c.h WHERE a.test_id=? AND a.prev<>'') INSERT INTO "+ARCHIVE+' (test_id,hash,prev,start,data) SELECT a.test_id,a.hash,a.prev,a.start,a.data FROM '+BACKUP_ARCHIVE+' a JOIN chain c ON a.hash=c.h WHERE a.test_id=? AND '+winner+' ON CONFLICT(test_id,hash) DO UPDATE SET prev=excluded.prev,start=excluded.start,data=excluded.data').bind(root,id,id,...winning));
  const closeMode=closeRequest!==null&&owner?[db.prepare('UPDATE '+MODE_TABLE+' SET enabled=0,request=? WHERE test_id=? AND request<=? AND '+winner).bind(closeRequest,id,closeRequest,...winning)]:[];
  return (await db.batch([stmt,...writes,...archiveWrites,...repairArchive,...closeMode,mirrorArchive,mirrorParts,mirrorHead,garbage(id),cleanBackup]))[0];
 };
 const row=async id=>{ensure(idOk(id));return db.prepare('SELECT * FROM '+TABLE+' WHERE test_id=?').bind(id).first()};
 const backupRow=async id=>{ensure(idOk(id));return db.prepare('SELECT * FROM '+BACKUP+' WHERE test_id=?').bind(id).first()};
 const readBackup=async(id,b)=>{
  ensure(b,'Independent copy missing');const x=await unpack(id,b.current,b.checksum,false,BACKUP_PARTS,BACKUP_ARCHIVE);
  ensure(x.revision===b.revision&&x.request===b.last_request,'Backup metadata mismatch');if(x.archiveRef)await verifyArchiveIndex(db,BACKUP_ARCHIVE,id,x.archiveRef);return x;
 };
 const current=async(id,r)=>{ensure(r,'Snapshot missing');const x=await unpack(id,r.current,r.checksum);ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');return x};
 const projectedRead=async(id,pointer,checksum)=>{
  if(!selectiveTurns)return unpack(id,pointer,checksum);
  const x=await unpack(id,pointer,checksum,true);
  if(!x.archiveRef){validate(x.state);ensure(x.narration===undefined||validNarrationContext(x.narration,x.state));return x}
  const m=x.state.memory,known=new Set(Object.values(m.npc_memory).flatMap(n=>n.known_record_ids));
  // A corrupt catalog can fall back to authenticated full bodies. A missing
  // required body must not be silently ignored: full validation will fail.
  try{
   const p=await projectArchive(db,ARCHIVE,id,x.archiveRef,known,x.state.simulation.turn);
   if(p){
    m.archive_catalog=p.keys;m.archive_context=p.context;
    validate(x.state);ensure(x.narration===undefined||validNarrationContext(x.narration,x.state));
    Object.defineProperty(x,'projection',{value:p.stats,enumerable:false});return x;
   }
  }catch{}
  return unpack(id,pointer,checksum);
 };
 const forTurn=async(id,r)=>{
  ensure(r,'Snapshot missing');const x=await projectedRead(id,r.current,r.checksum);
  ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');return x;
 };
 return {
  async init(){await db.prepare(createTable(TABLE)).run();await db.prepare(createParts(PARTS)).run();await db.prepare(archiveSchema(ARCHIVE)).run();await db.prepare(createTable(BACKUP)).run();await db.prepare(createParts(BACKUP_PARTS)).run();await db.prepare(archiveSchema(BACKUP_ARCHIVE)).run();if(owner)await db.prepare('CREATE TABLE IF NOT EXISTS '+MODE_TABLE+' (test_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, request INTEGER NOT NULL)').run();},
  async textMode(id){ensure(owner&&idOk(id));return db.prepare('SELECT enabled,request FROM '+MODE_TABLE+' WHERE test_id=?').bind(id).first()},
  async setTextMode(id,enabled,request,revision){
   ensure(owner&&idOk(id)&&int(request)&&[false,true,2].includes(enabled));
   // Navigation and mode changes do not write a world snapshot or a backup.
   // An older delivery cannot reopen a mode after a newer exit.
   const condition=enabled?" AND revision=? AND current<>'' AND last_request<? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.screen')='menu')":"";
   const q=await db.prepare('INSERT INTO '+MODE_TABLE+' (test_id,enabled,request) SELECT test_id,?,? FROM '+TABLE+' WHERE test_id=?'+condition+guard+' ON CONFLICT(test_id) DO UPDATE SET enabled=excluded.enabled,request=excluded.request WHERE request<excluded.request').bind(enabled===2?2:enabled?1:0,request,id,...(enabled?[revision,request,...auth]:[]),...auth).run();
   return q.meta.changes===1;
  },
  async inspect(id,{forGameplay=false}={}){
   const r=await row(id);
   if(!r){
    const b=await backupRow(id);if(!b)return null;
    let disaster=false;try{await readBackup(id,b);disaster=true}catch{}
    return {revision:b.revision,request:b.last_request,readable:false,backup:false,deleted:false,disaster};
   }
   const deleted=owner&&r.current===''&&r.checksum==='';
   let readable=false,snapshot;if(!deleted)try{snapshot=await (forGameplay?forTurn:current)(id,r);if(!forGameplay&&snapshot.archiveRef)await verifyArchiveIndex(db,ARCHIVE,id,snapshot.archiveRef);readable=true}catch{}
   let backup=false;if(r.previous)try{const p=await (forGameplay?projectedRead:unpack)(id,r.previous,r.previous_checksum);backup=p.revision<r.revision&&p.request<r.last_request}catch{}
   let disaster=false;if(!deleted&&!readable)try{const b=await backupRow(id);if(b?.revision===r.revision&&b.last_request===r.last_request){await readBackup(id,b);disaster=true}}catch{}
   return {revision:r.revision,request:r.last_request,readable,backup,deleted,disaster,...(forGameplay&&snapshot?{snapshot}:{})};
  },
  async create(id,state,request=-1){
   if(owner){
    ensure(int(request));
    const r=await row(id);if(!r&&await backupRow(id))return false;
    if(r&&!(r.current===''&&r.checksum===''&&request>r.last_request))return false;
    const p=await pack(id,r?r.revision+1:0,request,state,'',null,false,null,archiveThreshold);
    const stmt=r?db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND current='' AND checksum=''"+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,...auth):db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,0,?,?,?,NULL,NULL,?'+ownerWhere).bind(id,request,p.payload,p.checksum,Date.now(),...auth);
    return (await persist(id,stmt,p,r)).meta.changes===1;
   }
   if(await backupRow(id))return false;
   const p=await pack(id,0,-1,state,'',null,false,null,archiveThreshold);
   const stmt=db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) VALUES (?,0,-1,?,?,NULL,NULL,?)').bind(id,p.payload,p.checksum,Date.now());
   return (await persist(id,stmt,p)).meta.changes===1;
  },
  async read(id){return current(id,await row(id))},
  // External export/import is intentionally restricted to disposable diagnostic
  // state. Never export owner-bound sandbox, player rows, or raw Telegram data.
  async exportExternal(id){
   ensure(!owner&&idOk(id));const r=await row(id),x=await current(id,r);
   if(x.archiveRef)await verifyArchiveIndex(db,ARCHIVE,id,x.archiveRef);
   return {revision:x.revision,request:x.request,state:x.state,response:x.response,narration:x.narration??null};
  },
  async importExternal(id,snapshot,{confirmed}={}){
   ensure(!owner&&idOk(id)&&confirmed===true,'Explicit synthetic restore confirmation required');
   ensure(!await row(id)&&!await backupRow(id),'Restore target already exists');
   const {revision,request,state,response,narration}=snapshot;
   const p=await pack(id,revision,request,state,response,narration,true,null,archiveThreshold);
   const stmt=db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,?,?,?,?,NULL,NULL,? WHERE NOT EXISTS (SELECT 1 FROM '+BACKUP+' WHERE test_id=?)').bind(id,revision,request,p.payload,p.checksum,Date.now(),id);
   ensure((await persist(id,stmt,p)).meta.changes===1,'Restore target already exists');
   return current(id,await row(id));
  },
  // Read-only isolated diagnostic API. No player/sandbox reads, writes, AI
  // calls or scene advancement. This is not a full integrity audit.
  async selectMemory(id,queries,{npcId=null}={}){
   ensure(!owner&&Array.isArray(queries)&&queries.length<=16&&queries.every(q=>q&&typeof q.id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(q.id)&&(q.version===undefined||int(q.version,1))));
   ensure(npcId===null||typeof npcId==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(npcId));
   const r=await row(id);ensure(r,'Snapshot missing');
   const x=await unpack(id,r.current,r.checksum,true);
   ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');
   const m=x.state.memory,known=npcId===null?null:new Set(Object.hasOwn(m.npc_memory,npcId)?m.npc_memory[npcId].known_record_ids:[]);
   const allowed=queries.filter(q=>!known||known.has(q.id));
   const selected=x.archiveRef?await selectArchive(db,ARCHIVE,id,x.archiveRef,allowed):{records:allowed.map(()=>null),stats:{indexPages:0,dataPages:0,legacyPages:0,bodyBytes:0}};
   const working=records(m);
   const result=allowed.map((q,i)=>{
    let best=selected.records[i];
    for(const rec of working)if(rec.id===q.id&&rec.visibility==='player'&&(q.version===undefined||rec.version===q.version)&&(!best||rec.version>best.version))best=rec;
    return best;
   });
   // Do not expose references to unknown or hidden records. Keep identity,
   // version and confirmed content intact for allowed records.
   const visibleIds=new Set(result.filter(Boolean).map(rec=>rec.id));
   return {records:queries.map(q=>{const i=allowed.indexOf(q),rec=i<0?null:result[i];return rec?{...rec,refs:rec.refs.filter(key=>visibleIds.has(key))}:null}),stats:selected.stats,revision:x.revision};
  },
  async commit(id,revision,request,input,{useAI=false,ai=null,literary=false,clean=false,modeRequest=null,modeType=1}={}){
   ensure(int(revision)&&int(request));
   const r=await row(id),b=await backupRow(id),old=await (b&&b.revision===r?.revision&&b.last_request===r?.last_request?forTurn:current)(id,r);
   if(request===r.last_request)return {status:'duplicate',revision:r.revision,response:old.response};
   if(request<r.last_request||revision!==r.revision)return {status:'stale',revision:r.revision};
   const modeStillActive=async()=>{
    const m=await db.prepare('SELECT enabled,request FROM '+MODE_TABLE+' WHERE test_id=?').bind(id).first();
    return m?.enabled===modeType&&m.request===modeRequest;
   };
   if(modeRequest!==null){
    ensure(owner&&int(modeRequest)&&[1,2].includes(modeType)&&request>modeRequest&&useAI===(modeType===2),'Invalid text mode');
    if(!await modeStillActive())return {status:'conflict'};
    // Recheck consent before every provider call, not just before the first step.
    // An already in-flight call cannot be cancelled here; later calls are blocked.
    if(useAI&&typeof ai?.run==='function'){const provider=ai;ai={run:async(...args)=>{if(!await modeStillActive())throw Error('AI text mode closed');return provider.run(...args)}};}
   }
   const result=input.kind==='sequence'?(owner&&modeRequest!==null?await runTextSequence(old.state,input.steps,{useAI,ai,stillActive:modeStillActive,context:old.narration}):null):owner&&useAI?await sandboxAITurn(old.state,input,ai,{literary,clean}):simulateTurn(old.state,input,{npcVariant:0});
   ensure(result,'Sequences require an explicit synthetic text mode');
   if(result.cancelled)return {status:'conflict'};
   if(!result.changed)return {status:'unchanged',revision:r.revision,response:result.scene};
   // Mark a checkpoint only in the exact payload whose atomic write contains the full state.
   if(result.checkpointDue.length)result.state.memory=markCheckpoint(result.state.memory,result.checkpointDue);
   let narration=null,scene='';
   if(owner){
    if(input.kind==='sequence'){scene=result.scene;narration=result.narration}
    else if(clean){
     const facts=sceneFacts(old.state,result);
     const frame={before:old.state,result,facts,wording:result.sceneWording??facts.map(r=>storyPhraseOptions(r)[0]),input};
     const rendered=renderContextScene(simulateTurn(old.state,{kind:'menu'}).view,[frame],{context:old.narration,sequence:false});
     scene=rendered.scene;narration=rendered.context;
    }else scene=result.scene??renderScene(old.state,result);
   }
   const response=owner?(scene.length<=3600?scene:Array.from(scene).slice(0,1500).join('')+'…\n\n'+(input.kind==='sequence'?(result.view.decision?(result.view.decision.text+'\n'+result.view.decision.options.map(o=>'• '+o.text).join('\n')).slice(0,1500)+'\nКакое решение принимаешь?':'Что делаешь дальше?')+'\n\n':'')+'Открой /sandbox для текущего состояния и решения.'):'Ход '+result.state.simulation.turn+' · '+result.view.time;
   let p;try{p=await pack(id,r.revision+1,request,result.state,response,scene.length<=3600?narration:null,false,old,archiveThreshold)}catch(e){if(e instanceof SnapshotCapacityError)return {status:'capacity',revision:r.revision};throw e}
   const modeGuard=modeRequest===null?'':' AND EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND enabled=? AND request=?)';
   const stmt=db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,previous=current,previous_checksum=checksum,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=?'+guard+modeGuard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,...auth,...(modeRequest===null?[]:[id,modeType,modeRequest]));
   const changed=await persist(id,stmt,p,r);
   return changed.meta.changes===1?{status:'committed',revision:r.revision+1,response,...(old.projection?{projection:old.projection}:{})}:{status:'conflict'};
  },
  async recover(id,{revision,request,confirmed}){
   ensure(confirmed===true&&int(revision)&&int(request),'Explicit recovery confirmation required');
   const r=await row(id);ensure(r,'Snapshot missing');
   if(revision!==r.revision||request<=r.last_request)return {status:'stale'};
   const previous=await unpack(id,r.previous,r.previous_checksum);
   ensure(previous.revision<r.revision&&previous.request<r.last_request,'Invalid backup metadata');
   // Restore as a NEW revision; never reset the delivery high-water mark.
   const p=await pack(id,r.revision+1,request,previous.state,'Восстановлен предыдущий проверенный снимок.',previous.narration??null,true,previous,archiveThreshold);
   const modeFence=owner?' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)':'';
   const stmt=db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=? AND previous_checksum=?'+guard+modeFence).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,r.previous_checksum,...auth,...(owner?[id,request]:[]));
   const changed=await persist(id,stmt,p,r,true,false,request);
   return changed.meta.changes===1?{status:'restored',revision:r.revision+1}:{status:'conflict'};
  },
  async recoverDisaster(id,{revision,request,confirmed}){
   ensure(confirmed===true&&int(revision)&&int(request),'Explicit disaster recovery confirmation required');
   const r=await row(id),b=await backupRow(id);ensure(b&&(!r||r.current!==''),'Recovery source missing');
   if(revision!==b.revision||request<=b.last_request||r&&(b.revision!==r.revision||b.last_request!==r.last_request))return {status:'stale'};
   const verified=await readBackup(id,b);
   const p=await pack(id,b.revision+1,request,verified.state,'Восстановлен последний независимый снимок.',verified.narration??null,true,verified,archiveThreshold);
   const modeFence=owner?' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)':'';
   const sourceFence='EXISTS (SELECT 1 FROM '+BACKUP+' WHERE test_id=? AND revision=? AND checksum=?)';
   const stmt=r?db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,current=?,checksum=?,previous=NULL,previous_checksum=NULL,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=? AND '+sourceFence+guard+modeFence).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,id,b.revision,b.checksum,...auth,...(owner?[id,request]:[])):
    db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,?,?,?,?,NULL,NULL,? WHERE '+sourceFence+guard+modeFence).bind(id,b.revision+1,request,p.payload,p.checksum,Date.now(),id,b.revision,b.checksum,...auth,...(owner?[id,request]:[]));
   const changed=await persist(id,stmt,p,r,true,{ref:verified.archiveRef},request);
   return changed.meta.changes===1?{status:'restored',revision:b.revision+1}:{status:'conflict'};
  },
  async erase(id,revision,request){
   ensure(owner&&idOk(id)&&int(revision)&&int(request));
   const r=await row(id),modeFence=' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)';
   const stmt=r?db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current='',checksum='',previous=NULL,previous_checksum=NULL,touched=? WHERE test_id=? AND revision=? AND last_request<?"+guard+modeFence).bind(request,Date.now(),id,revision,request,...auth,id,request):
    db.prepare('INSERT OR IGNORE INTO '+TABLE+" (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,?,?,'','',NULL,NULL,? WHERE EXISTS (SELECT 1 FROM "+BACKUP+' WHERE test_id=? AND revision=? AND last_request<?)'+guard+modeFence).bind(id,revision+1,request,Date.now(),id,revision,request,...auth,id,request);
   const deleted=table=>db.prepare('DELETE FROM '+table+" WHERE test_id=? AND EXISTS (SELECT 1 FROM "+TABLE+" WHERE test_id=? AND current='' AND checksum='' AND last_request=?)").bind(id,id,request);
   const closeMode=db.prepare('UPDATE '+MODE_TABLE+" SET enabled=0,request=? WHERE test_id=? AND request<=? AND EXISTS (SELECT 1 FROM "+TABLE+" WHERE test_id=? AND current='' AND checksum='' AND last_request=?)").bind(request,id,request,id,request);
   const [q]=await db.batch([stmt,closeMode,garbage(id),...[ARCHIVE,BACKUP,BACKUP_PARTS,BACKUP_ARCHIVE].map(deleted)]);
   return q.meta.changes===1;
  },
  async remove(id){ensure(!owner);ensure(idOk(id));await db.batch([db.prepare('DELETE FROM '+TABLE+' WHERE test_id=?').bind(id),garbage(id),...[ARCHIVE,BACKUP,BACKUP_PARTS,BACKUP_ARCHIVE].map(table=>db.prepare('DELETE FROM '+table+' WHERE test_id=?').bind(id))]);return !await row(id)},
  // Only expired synthetic rows, never player data. If a Worker dies before
  // finally cleanup, the next manual diagnostic can remove the orphan.
  async cleanup(now=Date.now()){ensure(!owner);await db.batch([db.prepare('DELETE FROM '+TABLE+' WHERE touched<? AND test_id NOT IN (?,?)').bind(now-86400000,'test-50aa0000-0000-4000-8000-000000000001','test-50aa0000-0000-4000-8000-000000000002'),db.prepare('DELETE FROM '+PARTS+' WHERE NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+PARTS+'.test_id AND (head.current='+PARTS+'.manifest OR head.previous='+PARTS+'.manifest))'),db.prepare('DELETE FROM '+ARCHIVE+' WHERE NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+ARCHIVE+'.test_id)'),db.prepare('DELETE FROM '+BACKUP+' WHERE touched<? AND test_id NOT IN (?,?)').bind(now-86400000,'test-50aa0000-0000-4000-8000-000000000001','test-50aa0000-0000-4000-8000-000000000002'),...[BACKUP_PARTS,BACKUP_ARCHIVE].map(table=>db.prepare('DELETE FROM '+table+' WHERE NOT EXISTS (SELECT 1 FROM '+BACKUP+' b WHERE b.test_id='+table+'.test_id)'))]);}
 };
}
