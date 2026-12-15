// Server-save prototype for isolated synthetic game sessions only.
// Small snapshots remain inline; larger snapshots use immutable UTF-8 parts.
// One conditional SQL update and all associated part writes commit atomically.
// Sandbox writes only read the player table for authorization.
import {simulateTurn,gameTime} from './simulation.js';
import {renderScene,sceneFacts} from './narrative.js';
import {renderContextScene,validNarrationContext} from './story-render.js';
import {sandboxAITurn,storyPhraseOptions} from './sandbox-ai.js';
import {runTextSequence} from './sequence.js';
import {records,markCheckpoint} from './memory.js';
import {SANDBOX_ARCHIVE,DIAGNOSTIC_ARCHIVE,archiveSchema,appendArchive,readArchive,validateArchiveRef,selectArchive} from './archive-store.js';
const INLINE_MAX=700000, PART_BYTES=256000, ARCHIVE_THRESHOLD=4*1024*1024;
// Operational bound for working snapshots, not the independent archive. Never discard records to meet it.
// At most 33 part inserts in one batch; no individual value exceeds 256 KB.
const MAX=8*1024*1024, WRITE_MAX=MAX-4096;
const FORMAT='mlw-synthetic-parts-v1';
export const SANDBOX_PARTS='mlw_sandbox_parts_v1';
const DIAGNOSTIC_PARTS='mlw_save_diagnostic_parts_v1';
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
 const w=s.simulation,m=s.memory,all=records(m);
 ensure(w.turn===m.significant_turns&&(!w.turn||m.working.phase==='active'&&m.working.game_time===gameTime(w.minute)&&m.working.scene_id===w.location));
 const ids=new Set(all.map(r=>r.id));
 ensure(new Set(all.map(r=>r.id+'@'+r.version)).size===all.length&&all.every(r=>r.refs.every(id=>ids.has(id)))&&Object.values(m.npc_memory).every(n=>n.known_record_ids.every(id=>ids.has(id))));
 ensure(m.last_checkpoint_turn<=w.turn&&m.checkpoints.every(c=>c.complete===true&&c.turn<=w.turn));
}
async function pack(id,revision,request,state,response,narration=null,restoring=false,prior=null,archiveThreshold=ARCHIVE_THRESHOLD){
 ensure(idOk(id)&&int(revision)&&int(request,-1)&&typeof response==='string'&&response.length<=4000);
 validate(state);
 ensure(narration===null||validNarrationContext(narration,state),'Invalid narration context');
 const groups=state.memory.archive;
 let archive=null,archiveWrites=[],stored=state;
 // Legacy small snapshots stay unchanged. Large archives transition once;
 // after transition add only new groups and reuse the authenticated prefix.
 if(prior?.archiveRef||enc.encode(JSON.stringify(groups)).length>=archiveThreshold){
  const ref=prior?.archiveRef??null,prefix=ref?.groups??0;
  ensure(groups.length>=prefix&&(!prefix||JSON.stringify(groups.slice(0,prefix))===JSON.stringify(prior.state.memory.archive)),'Archive prefix changed');
  const added=await appendArchive(id,ref,groups.slice(prefix));
  if(!added)throw new SnapshotCapacityError();
  archive=added.ref;archiveWrites=added.writes;
  stored={...state,memory:{...state.memory,archive:[]}};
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
export function serverSave(db,{owner=null,archiveThreshold=ARCHIVE_THRESHOLD}={}){
 const TABLE=owner?SANDBOX_TABLE:'mlw_save_diagnostics_v1',PARTS=owner?SANDBOX_PARTS:DIAGNOSTIC_PARTS,ARCHIVE=owner?SANDBOX_ARCHIVE:DIAGNOSTIC_ARCHIVE;
 const guard=owner?" AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.consentAt') IS NOT NULL)":"";
 const auth=owner?[owner.id,owner.session]:[];
 const ownerWhere=owner?' WHERE 1=1'+guard:'';

 // Pointer and full payload are bound to the same test ID. A missing,
 // reordered, oversized or tampered part cannot produce a readable snapshot.
 const unpack=async(id,pointer,checksum,selective=false)=>{
  if(!isManifest(pointer))return validatePayload(id,pointer,checksum,ref=>readArchive(db,ARCHIVE,id,ref),selective);
  ensure(pointer.length<=1024,'Invalid snapshot manifest');
  const m=JSON.parse(pointer);
  ensure(m.format===FORMAT&&Object.keys(m).length===4&&/^[a-f0-9-]{36}$/.test(m.snapshot)&&int(m.count,1)&&m.count<=Math.ceil(MAX/(PART_BYTES-3))&&int(m.bytes,INLINE_MAX+1)&&m.bytes<=MAX,'Invalid snapshot manifest');
  const rows=(await db.prepare('SELECT part,data FROM '+PARTS+' WHERE test_id=? AND snapshot_id=? AND manifest=? ORDER BY part').bind(id,m.snapshot,pointer).all()).results;
  ensure(rows.length===m.count,'Snapshot parts missing');
  let size=0;
  for(let i=0;i<rows.length;i++){
   const r=rows[i];ensure(r.part===i&&typeof r.data==='string','Invalid snapshot part');
   const n=enc.encode(r.data).length;ensure(n>0&&n<=PART_BYTES,'Invalid snapshot part size');size+=n;
  }
  ensure(size===m.bytes,'Snapshot part size mismatch');
  return validatePayload(id,rows.map(r=>r.data).join(''),checksum,ref=>readArchive(db,ARCHIVE,id,ref),selective);
 };
 const garbage=id=>db.prepare('DELETE FROM '+PARTS+' WHERE test_id=? AND NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+PARTS+'.test_id AND (head.current='+PARTS+'.manifest OR head.previous='+PARTS+'.manifest))').bind(id);
 // The compare-and-swap head is written first inside the transaction.
 // Part rows are inserted only for the winning pointer. A failed insert
 // rolls back the head and all part writes. Reclaim only unreferenced parts.
 const persist=async(id,stmt,p,old=null,forceCleanup=false)=>{
  if(!p.parts.length&&!p.archiveWrites.length&&!forceCleanup&&!isManifest(old?.current)&&!isManifest(old?.previous))return stmt.run();
  const writes=p.parts.map((data,i)=>db.prepare('INSERT INTO '+PARTS+' (test_id,snapshot_id,manifest,part,data) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=?)').bind(id,p.snapshot,p.payload,i,data,id,p.payload,p.checksum));
  const archiveWrites=p.archiveWrites.map(page=>db.prepare('INSERT INTO '+ARCHIVE+' (test_id,hash,prev,start,data) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM '+TABLE+' WHERE test_id=? AND current=? AND checksum=?) ON CONFLICT(test_id,hash) DO UPDATE SET prev=excluded.prev,start=excluded.start,data=excluded.data WHERE prev<>excluded.prev OR start<>excluded.start OR data<>excluded.data').bind(id,page.hash,page.prev,page.start,page.data,id,p.payload,p.checksum));
  return (await db.batch([stmt,...writes,...archiveWrites,garbage(id)]))[0];
 };
 const row=async id=>{ensure(idOk(id));return db.prepare('SELECT * FROM '+TABLE+' WHERE test_id=?').bind(id).first()};
 const current=async(id,r)=>{ensure(r,'Snapshot missing');const x=await unpack(id,r.current,r.checksum);ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');return x};
 return {
  async init(){await db.prepare(createTable(TABLE)).run();await db.prepare(createParts(PARTS)).run();await db.prepare(archiveSchema(ARCHIVE)).run();if(owner)await db.prepare('CREATE TABLE IF NOT EXISTS '+MODE_TABLE+' (test_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, request INTEGER NOT NULL)').run();},
  async textMode(id){ensure(owner&&idOk(id));return db.prepare('SELECT enabled,request FROM '+MODE_TABLE+' WHERE test_id=?').bind(id).first()},
  async setTextMode(id,enabled,request,revision){
   ensure(owner&&idOk(id)&&int(request)&&[false,true,2].includes(enabled));
   // Navigation and mode changes do not write a world snapshot or a backup.
   // An older delivery cannot reopen a mode after a newer exit.
   const condition=enabled?" AND revision=? AND current<>'' AND last_request<? AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.screen')='menu')":"";
   const q=await db.prepare('INSERT INTO '+MODE_TABLE+' (test_id,enabled,request) SELECT test_id,?,? FROM '+TABLE+' WHERE test_id=?'+condition+guard+' ON CONFLICT(test_id) DO UPDATE SET enabled=excluded.enabled,request=excluded.request WHERE request<excluded.request').bind(enabled===2?2:enabled?1:0,request,id,...(enabled?[revision,request,...auth]:[]),...auth).run();
   return q.meta.changes===1;
  },
  async inspect(id){
   const r=await row(id);if(!r)return null;
   const deleted=owner&&r.current===''&&r.checksum==='';
   let readable=false;if(!deleted)try{await current(id,r);readable=true}catch{}
   let backup=false;if(r.previous)try{const p=await unpack(id,r.previous,r.previous_checksum);backup=p.revision<r.revision&&p.request<r.last_request}catch{}
   return {revision:r.revision,request:r.last_request,readable,backup,deleted};
  },
  async create(id,state,request=-1){
   if(owner){
    ensure(int(request));
    const r=await row(id);
    if(r&&!(r.current===''&&r.checksum===''&&request>r.last_request))return false;
    const p=await pack(id,r?r.revision+1:0,request,state,'',null,false,null,archiveThreshold);
    const stmt=r?db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND current='' AND checksum=''"+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,...auth):db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,0,?,?,?,NULL,NULL,?'+ownerWhere).bind(id,request,p.payload,p.checksum,Date.now(),...auth);
    return (await persist(id,stmt,p,r)).meta.changes===1;
   }
   const p=await pack(id,0,-1,state,'',null,false,null,archiveThreshold);
   const stmt=db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) VALUES (?,0,-1,?,?,NULL,NULL,?)').bind(id,p.payload,p.checksum,Date.now());
   return (await persist(id,stmt,p)).meta.changes===1;
  },
  async read(id){return current(id,await row(id))},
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
   const r=await row(id),old=await current(id,r);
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
   return changed.meta.changes===1?{status:'committed',revision:r.revision+1,response}:{status:'conflict'};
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
   const changed=await persist(id,stmt,p,r,true);
   return changed.meta.changes===1?{status:'restored',revision:r.revision+1}:{status:'conflict'};
  },
  async erase(id,revision,request){
   ensure(owner&&idOk(id)&&int(revision)&&int(request));
   const stmt=db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current='',checksum='',previous=NULL,previous_checksum=NULL,touched=? WHERE test_id=? AND revision=? AND last_request<?"+guard+' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)').bind(request,Date.now(),id,revision,request,...auth,id,request);
   const [q]=await db.batch([stmt,garbage(id),db.prepare('DELETE FROM '+ARCHIVE+" WHERE test_id=? AND EXISTS (SELECT 1 FROM "+TABLE+" WHERE test_id=? AND current='' AND checksum='' AND last_request=?)").bind(id,id,request)]);
   return q.meta.changes===1;
  },
  async remove(id){ensure(!owner);ensure(idOk(id));await db.batch([db.prepare('DELETE FROM '+TABLE+' WHERE test_id=?').bind(id),garbage(id),db.prepare('DELETE FROM '+ARCHIVE+' WHERE test_id=?').bind(id)]);return !await row(id)},
  // Only expired synthetic rows, never player data. If a Worker dies before
  // finally cleanup, the next manual diagnostic can remove the orphan.
  async cleanup(now=Date.now()){ensure(!owner);await db.batch([db.prepare('DELETE FROM '+TABLE+' WHERE touched<?').bind(now-86400000),db.prepare('DELETE FROM '+PARTS+' WHERE NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+PARTS+'.test_id AND (head.current='+PARTS+'.manifest OR head.previous='+PARTS+'.manifest))'),db.prepare('DELETE FROM '+ARCHIVE+' WHERE NOT EXISTS (SELECT 1 FROM '+TABLE+' AS head WHERE head.test_id='+ARCHIVE+'.test_id)')]);}
 };
}
