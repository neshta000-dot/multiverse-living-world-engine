// Server-save prototype for isolated synthetic game sessions only.
// A single conditional SQL UPDATE atomically moves current -> previous and
// commits the next state + delivery receipt. Sandbox writes only read the player table for authorization.
import {simulateTurn,gameTime} from './simulation.js';
import {renderScene} from './narrative.js';
import {sandboxAITurn} from './sandbox-ai.js';
import {records,markCheckpoint} from './memory.js';
const MAX=700000;
export const SANDBOX_TABLE='mlw_sandbox_v1';
const createTable=TABLE=>'CREATE TABLE IF NOT EXISTS '+TABLE+' (test_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_request INTEGER NOT NULL, current TEXT NOT NULL, checksum TEXT NOT NULL, previous TEXT, previous_checksum TEXT, touched INTEGER NOT NULL)';
const ensure=(v,m='Invalid synthetic snapshot')=>{if(!v)throw Error(m)};
const idOk=id=>typeof id==='string'&&/^test-[a-f0-9-]{36}$/.test(id);
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const enc=new TextEncoder();
const digest=async(id,payload)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(id+'\n'+payload))),x=>x.toString(16).padStart(2,'0')).join('');
function validate(s){
 ensure(s?.story_id==='synthetic-server-save'&&s.storyStatus==='active'&&s.consentAt==='synthetic'&&s.confirmed===true);
 simulateTurn(s,{kind:'menu'});
 const w=s.simulation,m=s.memory,all=records(m);
 ensure(w.turn===m.significant_turns&&(!w.turn||m.working.phase==='active'&&m.working.game_time===gameTime(w.minute)&&m.working.scene_id===w.location));
 ensure(new Set(all.map(r=>r.id+'@'+r.version)).size===all.length&&all.every(r=>r.refs.every(id=>all.some(x=>x.id===id)))&&Object.values(m.npc_memory).every(n=>n.known_record_ids.every(id=>all.some(x=>x.id===id))));
 ensure(m.last_checkpoint_turn<=w.turn&&m.checkpoints.every(c=>c.complete===true&&c.turn<=w.turn));
}
async function pack(id,revision,request,state,response){
 ensure(idOk(id)&&int(revision)&&int(request,-1)&&typeof response==='string'&&response.length<=4000);
 validate(state);
 const payload=JSON.stringify({format:'mlw-synthetic-server-v1',revision,request,state,response});
 ensure(enc.encode(payload).length<=MAX,'Snapshot size limit');
 return {payload,checksum:await digest(id,payload)};
}
async function unpack(id,payload,checksum){
 ensure(typeof payload==='string'&&enc.encode(payload).length<=MAX&&await digest(id,payload)===checksum,'Snapshot checksum mismatch');
 const x=JSON.parse(payload);
 ensure(x.format==='mlw-synthetic-server-v1'&&int(x.revision)&&int(x.request,-1)&&typeof x.response==='string'&&x.response.length<=4000);
 validate(x.state);return x;
}
export function serverSave(db,{owner=null}={}){
 const TABLE=owner?SANDBOX_TABLE:'mlw_save_diagnostics_v1';
 const guard=owner?" AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.consentAt') IS NOT NULL)":"";
 const auth=owner?[owner.id,owner.session]:[];
 const ownerWhere=owner?' WHERE 1=1'+guard:'';

 const row=async id=>{ensure(idOk(id));return db.prepare('SELECT * FROM '+TABLE+' WHERE test_id=?').bind(id).first()};
 const current=async(id,r)=>{ensure(r,'Snapshot missing');const x=await unpack(id,r.current,r.checksum);ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');return x};
 return {
  async init(){await db.prepare(createTable(TABLE)).run();},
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
    const p=await pack(id,r?r.revision+1:0,request,state,'');
    const q=r?await db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND current='' AND checksum=''"+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,...auth).run():await db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,0,?,?,?,NULL,NULL,?'+ownerWhere).bind(id,request,p.payload,p.checksum,Date.now(),...auth).run();
    return q.meta.changes===1;
   }
   const p=await pack(id,0,-1,state,'');
   const r=await db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) VALUES (?,0,-1,?,?,NULL,NULL,?)').bind(id,p.payload,p.checksum,Date.now()).run();
   return r.meta.changes===1;
  },
  async read(id){return current(id,await row(id))},
  async commit(id,revision,request,input,{useAI=false,ai=null,literary=false,clean=false}={}){
   ensure(int(revision)&&int(request));
   const r=await row(id),old=await current(id,r);
   if(request===r.last_request)return {status:'duplicate',revision:r.revision,response:old.response};
   if(request<r.last_request||revision!==r.revision)return {status:'stale',revision:r.revision};
   const result=owner&&useAI?await sandboxAITurn(old.state,input,ai,{literary,clean}):simulateTurn(old.state,input,{npcVariant:0});
   if(!result.changed)return {status:'unchanged',revision:r.revision};
   // Mark a checkpoint only in the exact payload whose atomic write contains the full state.
   if(result.checkpointDue.length)result.state.memory=markCheckpoint(result.state.memory,result.checkpointDue);
   const scene=owner?(result.scene??renderScene(old.state,result)):'';
   const response=owner?(scene.length<=3600?scene:Array.from(scene).slice(0,1700).join('')+'…\n\nОткрой /sandbox для текущего состояния и решения.'):'Ход '+result.state.simulation.turn+' · '+result.view.time;
   const p=await pack(id,r.revision+1,request,result.state,response);
   const changed=await db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,previous=current,previous_checksum=checksum,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=?'+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,...auth).run();
   return changed.meta.changes===1?{status:'committed',revision:r.revision+1,response}:{status:'conflict'};
  },
  async recover(id,{revision,request,confirmed}){
   ensure(confirmed===true&&int(revision)&&int(request),'Explicit recovery confirmation required');
   const r=await row(id);ensure(r,'Snapshot missing');
   if(revision!==r.revision||request<=r.last_request)return {status:'stale'};
   const previous=await unpack(id,r.previous,r.previous_checksum);
   ensure(previous.revision<r.revision&&previous.request<r.last_request,'Invalid backup metadata');
   // Restore as a NEW revision; never reset the delivery high-water mark.
   const p=await pack(id,r.revision+1,request,previous.state,'Восстановлен предыдущий проверенный снимок.');
   const changed=await db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=? AND previous_checksum=?'+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,r.previous_checksum,...auth).run();
   return changed.meta.changes===1?{status:'restored',revision:r.revision+1}:{status:'conflict'};
  },
  async erase(id,revision,request){
   ensure(owner&&idOk(id)&&int(revision)&&int(request));
   const q=await db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current='',checksum='',previous=NULL,previous_checksum=NULL,touched=? WHERE test_id=? AND revision=? AND last_request<?"+guard).bind(request,Date.now(),id,revision,request,...auth).run();
   return q.meta.changes===1;
  },
  async remove(id){ensure(!owner);ensure(idOk(id));await db.prepare('DELETE FROM '+TABLE+' WHERE test_id=?').bind(id).run();return !await row(id)},
  // Only expired synthetic rows, never player data. If a Worker dies before
  // finally cleanup, the next manual diagnostic can remove the orphan.
  async cleanup(now=Date.now()){ensure(!owner);await db.prepare('DELETE FROM '+TABLE+' WHERE touched<?').bind(now-86400000).run();}
 };
}
