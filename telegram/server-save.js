// Server-save prototype for isolated synthetic game sessions only.
// A single conditional SQL UPDATE atomically moves current -> previous and
// commits the next state + delivery receipt. Sandbox writes only read the player table for authorization.
import {simulateTurn,gameTime} from './simulation.js';
import {renderScene,sceneFacts} from './narrative.js';
import {renderContextScene,validNarrationContext} from './story-render.js';
import {sandboxAITurn,storyPhraseOptions} from './sandbox-ai.js';
import {runTextSequence} from './sequence.js';
import {records,markCheckpoint} from './memory.js';
const MAX=700000;
export const SANDBOX_TABLE='mlw_sandbox_v1';
export const MODE_TABLE='mlw_sandbox_text_v1';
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
async function pack(id,revision,request,state,response,narration=null){
 ensure(idOk(id)&&int(revision)&&int(request,-1)&&typeof response==='string'&&response.length<=4000);
 validate(state);
 ensure(narration===null||validNarrationContext(narration,state),'Invalid narration context');
 const payload=JSON.stringify({format:'mlw-synthetic-server-v1',revision,request,state,response,...(narration?{narration}:{})});
 ensure(enc.encode(payload).length<=MAX,'Snapshot size limit');
 return {payload,checksum:await digest(id,payload)};
}
async function unpack(id,payload,checksum){
 ensure(typeof payload==='string'&&enc.encode(payload).length<=MAX&&await digest(id,payload)===checksum,'Snapshot checksum mismatch');
 const x=JSON.parse(payload);
 ensure(x.format==='mlw-synthetic-server-v1'&&int(x.revision)&&int(x.request,-1)&&typeof x.response==='string'&&x.response.length<=4000);
 validate(x.state);ensure(x.narration===undefined||validNarrationContext(x.narration,x.state),'Invalid narration context');return x;
}
export function serverSave(db,{owner=null}={}){
 const TABLE=owner?SANDBOX_TABLE:'mlw_save_diagnostics_v1';
 const guard=owner?" AND EXISTS (SELECT 1 FROM mlw_players_v1 WHERE telegram_id=? AND json_extract(state,'$.session')=? AND json_extract(state,'$.consentAt') IS NOT NULL)":"";
 const auth=owner?[owner.id,owner.session]:[];
 const ownerWhere=owner?' WHERE 1=1'+guard:'';

 const row=async id=>{ensure(idOk(id));return db.prepare('SELECT * FROM '+TABLE+' WHERE test_id=?').bind(id).first()};
 const current=async(id,r)=>{ensure(r,'Snapshot missing');const x=await unpack(id,r.current,r.checksum);ensure(x.revision===r.revision&&x.request===r.last_request,'Snapshot metadata mismatch');return x};
 return {
  async init(){await db.prepare(createTable(TABLE)).run();if(owner)await db.prepare('CREATE TABLE IF NOT EXISTS '+MODE_TABLE+' (test_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, request INTEGER NOT NULL)').run();},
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
    const p=await pack(id,r?r.revision+1:0,request,state,'');
    const q=r?await db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND current='' AND checksum=''"+guard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,...auth).run():await db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) SELECT ?,0,?,?,?,NULL,NULL,?'+ownerWhere).bind(id,request,p.payload,p.checksum,Date.now(),...auth).run();
    return q.meta.changes===1;
   }
   const p=await pack(id,0,-1,state,'');
   const r=await db.prepare('INSERT OR IGNORE INTO '+TABLE+' (test_id,revision,last_request,current,checksum,previous,previous_checksum,touched) VALUES (?,0,-1,?,?,NULL,NULL,?)').bind(id,p.payload,p.checksum,Date.now()).run();
   return r.meta.changes===1;
  },
  async read(id){return current(id,await row(id))},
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
   const p=await pack(id,r.revision+1,request,result.state,response,scene.length<=3600?narration:null);
   const modeGuard=modeRequest===null?'':' AND EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND enabled=? AND request=?)';
   const changed=await db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,previous=current,previous_checksum=checksum,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=?'+guard+modeGuard).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,...auth,...(modeRequest===null?[]:[id,modeType,modeRequest])).run();
   return changed.meta.changes===1?{status:'committed',revision:r.revision+1,response}:{status:'conflict'};
  },
  async recover(id,{revision,request,confirmed}){
   ensure(confirmed===true&&int(revision)&&int(request),'Explicit recovery confirmation required');
   const r=await row(id);ensure(r,'Snapshot missing');
   if(revision!==r.revision||request<=r.last_request)return {status:'stale'};
   const previous=await unpack(id,r.previous,r.previous_checksum);
   ensure(previous.revision<r.revision&&previous.request<r.last_request,'Invalid backup metadata');
   // Restore as a NEW revision; never reset the delivery high-water mark.
   const p=await pack(id,r.revision+1,request,previous.state,'Восстановлен предыдущий проверенный снимок.',previous.narration??null);
   const modeFence=owner?' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)':'';
   const changed=await db.prepare('UPDATE '+TABLE+' SET revision=revision+1,last_request=?,current=?,checksum=?,touched=? WHERE test_id=? AND revision=? AND checksum=? AND last_request=? AND previous_checksum=?'+guard+modeFence).bind(request,p.payload,p.checksum,Date.now(),id,r.revision,r.checksum,r.last_request,r.previous_checksum,...auth,...(owner?[id,request]:[])).run();
   return changed.meta.changes===1?{status:'restored',revision:r.revision+1}:{status:'conflict'};
  },
  async erase(id,revision,request){
   ensure(owner&&idOk(id)&&int(revision)&&int(request));
   const q=await db.prepare('UPDATE '+TABLE+" SET revision=revision+1,last_request=?,current='',checksum='',previous=NULL,previous_checksum=NULL,touched=? WHERE test_id=? AND revision=? AND last_request<?"+guard+' AND NOT EXISTS (SELECT 1 FROM '+MODE_TABLE+' WHERE test_id=? AND request>?)').bind(request,Date.now(),id,revision,request,...auth,id,request).run();
   return q.meta.changes===1;
  },
  async remove(id){ensure(!owner);ensure(idOk(id));await db.prepare('DELETE FROM '+TABLE+' WHERE test_id=?').bind(id).run();return !await row(id)},
  // Only expired synthetic rows, never player data. If a Worker dies before
  // finally cleanup, the next manual diagnostic can remove the orphan.
  async cleanup(now=Date.now()){ensure(!owner);await db.prepare('DELETE FROM '+TABLE+' WHERE touched<?').bind(now-86400000).run();}
 };
}
