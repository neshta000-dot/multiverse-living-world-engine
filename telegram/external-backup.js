// Optional R2 external recovery for generated diagnostic characters ONLY.
// No real player IDs, profile, sandbox text, or personal history are read.
import {serverSave} from './server-save.js';
import {generateWorld,compileWorld} from './worlds.js';
import {newMemory} from './memory.js';

const PREFIX='mlw/diagnostic-external-v1/';
const FORMAT='mlw-external-synthetic-v1';
const LIMIT=16*1024*1024; // explicit operational bound, never truncate history
const enc=new TextEncoder();
export const CANARY_ID='test-50aa0000-0000-4000-8000-000000000001';
const ensure=(v,m)=>{if(!v)throw Error(m)};
const validId=id=>typeof id==='string'&&/^test-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const key=id=>{ensure(validId(id),'Invalid diagnostic ID');return PREFIX+id+'.json'};
const hash=async(value)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const pack=async(id,snapshot)=>{
 ensure(snapshot.state?.story_id==='synthetic-server-save'&&snapshot.state?.consentAt==='synthetic','Synthetic only');
 const payload=JSON.stringify({format:FORMAT,id,snapshot});
 ensure(enc.encode(payload).length<=LIMIT,'External backup capacity exceeded');
 return JSON.stringify({payload,checksum:await hash(payload)});
};
const unpack=async(id,object)=>{
 ensure(object&&integer(object.size)&&object.size<=LIMIT*2+1024,'Missing or oversized external object');
 const raw=await object.text(),outer=JSON.parse(raw);
 ensure(typeof outer.payload==='string'&&enc.encode(outer.payload).length<=LIMIT&&await hash(outer.payload)===outer.checksum,'External checksum mismatch');
 const {format,id:source,snapshot}=JSON.parse(outer.payload);
 ensure(format===FORMAT&&source===id&&integer(snapshot?.revision)&&integer(snapshot?.request,-1)&&snapshot?.state?.story_id==='synthetic-server-save'&&snapshot.state.consentAt==='synthetic','Invalid external backup');
 return {snapshot,checksum:outer.checksum,etag:object.etag};
};
export function externalBackup(bucket){
 ensure(bucket&&typeof bucket.get==='function'&&typeof bucket.put==='function','R2 not configured');
 return {
  async read(id){const object=await bucket.get(key(id));return object?unpack(id,object):null},
  // Atomic object replacement with compare-and-swap. Failed/stale writes
  // retain the previous verified copy; no delete-before-write.
  async sync(db,id){
   const store=serverSave(db),snapshot=await store.exportExternal(id),body=await pack(id,snapshot),checksum=JSON.parse(body).checksum;
   for(let attempt=0;attempt<4;attempt++){
    const old=await this.read(id);
    if(old?.snapshot.revision>snapshot.revision)return {status:'stale',revision:old.snapshot.revision};
    if(old?.snapshot.revision===snapshot.revision){
     ensure(old.checksum===checksum,'Conflicting external revision');return {status:'unchanged',revision:snapshot.revision};
    }
    const onlyIf=old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'};
    if(await bucket.put(key(id),body,{onlyIf})){
     const checked=await this.read(id);
     ensure(checked&&checked.snapshot.revision>=snapshot.revision,'External write not verified');
     if(checked.snapshot.revision===snapshot.revision)ensure(checked.checksum===checksum,'External write differs');
     return {status:'backed-up',revision:checked.snapshot.revision};
    }
   }
   throw Error('External backup concurrency conflict');
  },
  async restore(db,id,{confirmed=false,revision,checksum}={}){
   ensure(confirmed===true,'Explicit external restore confirmation required');
   const saved=await this.read(id);
   ensure(saved&&saved.snapshot.revision===revision&&saved.checksum===checksum,'External restore selection changed');
   const store=serverSave(db,{archiveThreshold:1});await store.init();
   return store.importExternal(id,saved.snapshot,{confirmed:true});
  },
  async removeDiagnostic(id){
   ensure(id!==CANARY_ID,'Scheduled backup cannot be removed by diagnostics');
   await bucket.delete(key(id));return !await bucket.get(key(id));
  }
 };
}
export function externalFixture(){
 const s={storyStatus:'active',story_id:'synthetic-server-save',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({seed:77,genre:'fantasy',era:'late',timeline:'canonical'}))};
 s.memory.archive=[{summary:'External synthetic fixture',records:Array.from({length:240},(_,i)=>({id:'external-event-'+i,version:1,game_time:'День 1 00:00',text:'Искусственная архивная запись 🧪 '.repeat(80),status:'observed',visibility:'player',refs:i?['external-event-'+(i-1)]:[],kind:'world'}))}];
 return s;
}
// Scheduler can only access this fixed synthetic ID. No scan of player or
// sandbox tables. On complete loss it never silently recreates/restores.
export async function scheduledExternalBackup(env){
 if(env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||!env.BACKUP_BUCKET)return {status:'disabled'};
 const source=serverSave(env.DB,{archiveThreshold:1}),external=externalBackup(env.BACKUP_BUCKET);
 await source.init();
 const existing=await source.inspect(CANARY_ID),copy=await external.read(CANARY_ID);
 if(!existing&&copy){
  // Operator must select the exact verified revision and checksum. Until
  // then no new D1 snapshot or game turn is created.
  if(env.MLW_EXTERNAL_RESTORE_CONFIRM!==copy.snapshot.revision+':'+copy.checksum)return {status:'recovery-required',revision:copy.snapshot.revision};
  await external.restore(env.DB,CANARY_ID,{confirmed:true,revision:copy.snapshot.revision,checksum:copy.checksum});
  return {status:'restored',revision:copy.snapshot.revision};
 }
 if(!existing){await source.create(CANARY_ID,externalFixture());}
 const current=await source.read(CANARY_ID);
 // A single synthetic turn exercises automatic backup of an accepted turn;
 // later cron retries sync without advancing time or duplicating the turn.
 if(current.revision===0)await source.commit(CANARY_ID,0,1,{kind:'observe'});
 return external.sync(env.DB,CANARY_ID);
}

// Live diagnostic simulates total loss of one artificial save by removing
// every D1 row belonging to that ID. No table is dropped in a shared DB.
// Tests additionally restore into a completely empty separate SQLite DB.
export async function externalRecoveryDiagnostics(db,bucket){
 const store=serverSave(db,{archiveThreshold:1}),external=externalBackup(bucket),id='test-'+crypto.randomUUID();
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const rejected=async f=>{try{await f();return false}catch{return true}};
 await store.init();
 let checks,clean=false;
 try{
  await store.create(id,externalFixture());
  const first=await external.sync(db,id);
  await store.commit(id,0,10,{kind:'observe'});
  const second=await external.sync(db,id),saved=await external.read(id),original=await store.exportExternal(id);
  const repeated=await external.sync(db,id);
  const refusedExisting=await rejected(()=>external.restore(db,id,{confirmed:true,revision:saved.snapshot.revision,checksum:saved.checksum}));
  await store.remove(id);
  const lost=await store.inspect(id)===null;
  const denied=await rejected(()=>external.restore(db,id,{revision:saved.snapshot.revision,checksum:saved.checksum}));
  const wrong=await rejected(()=>external.restore(db,id,{confirmed:true,revision:saved.snapshot.revision,checksum:'wrong'}));
  await external.restore(db,id,{confirmed:true,revision:saved.snapshot.revision,checksum:saved.checksum});
  const recovered=await store.exportExternal(id);
  const dup=await store.commit(id,0,10,{kind:'wait',minutes:50});
  const next=await store.commit(id,1,11,{kind:'wait',minutes:1});
  checks={external:first.status==='backed-up'&&second.status==='backed-up',verified:same(saved.snapshot,original),idempotent:repeated.status==='unchanged',lost,confirmation:denied&&wrong,nonOverwrite:refusedExisting,restore:same(original,recovered),continued:dup.status==='duplicate'&&next.status==='committed'};
 }finally{
  const a=await store.remove(id),b=await external.removeDiagnostic(id);clean=a&&b;
 }
 return {...checks,clean};
}
