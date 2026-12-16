// Optional R2 external recovery for generated diagnostic characters ONLY.
// No real player IDs, profile, sandbox text, or personal history are read.
import {serverSave} from './server-save.js';
import {generateWorld,compileWorld} from './worlds.js';
import {newMemory} from './memory.js';

const PREFIX='mlw/diagnostic-external-v1/';
const FORMAT='mlw-external-synthetic-v1';
const LIMIT=16*1024*1024; // explicit operational bound, never truncate history
const enc=new TextEncoder();
export const VERSION_CANARY_ID='test-50aa0000-0000-4000-8000-000000000002';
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
// Shared envelope encoding for an independent storage provider. The exact
// R2 checksum remains the authority for the copied synthetic revision.
export async function encodeExternalSnapshot(id,snapshot){key(id);return pack(id,snapshot)}
export async function decodeExternalSnapshot(id,body){
 key(id);ensure(typeof body==='string','Invalid external body');
 return unpack(id,{size:enc.encode(body).length,text:async()=>body});
}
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
   ensure(id!==CANARY_ID&&id!==VERSION_CANARY_ID,'Scheduled backup cannot be removed by diagnostics');
   await bucket.delete(key(id));return !await bucket.get(key(id));
  }
 };
}
// Independent immutable revision objects. Never overwrite a revision even
// when its contents are damaged; an operator must select a verified copy.
const versionKey=(id,revision)=>{
 ensure(validId(id)&&integer(revision),'Invalid diagnostic revision');
 return 'mlw/diagnostic-versions-v1/'+id+'/rev-'+revision+'.json';
};
export function versionedExternalBackup(bucket){
 ensure(bucket&&typeof bucket.get==='function'&&typeof bucket.put==='function','R2 not configured');
 return {
  async read(id,revision){
   const object=await bucket.get(versionKey(id,revision));
   if(!object)return null;
   const saved=await unpack(id,object);
   ensure(saved.snapshot.revision===revision,'External revision key mismatch');
   return saved;
  },
  async sync(db,id){
   versionKey(id,0); // reject non-diagnostic IDs before reading D1
   const snapshot=await serverSave(db).exportExternal(id);
   const body=await pack(id,snapshot),checksum=JSON.parse(body).checksum;
   const revision=snapshot.revision,k=versionKey(id,revision);
   const written=await bucket.put(k,body,{onlyIf:{etagDoesNotMatch:'*'}});
   const verified=await this.read(id,revision);
   ensure(verified&&verified.checksum===checksum,'Conflicting or unverified immutable revision');
   return {status:written?'backed-up':'unchanged',revision,checksum};
  },
  async restore(db,id,{confirmed=false,revision,checksum}={}){
   ensure(confirmed===true,'Explicit version restore confirmation required');
   const saved=await this.read(id,revision);
   ensure(saved&&saved.checksum===checksum,'External version selection changed');
   const store=serverSave(db,{archiveThreshold:1});await store.init();
   return store.importExternal(id,saved.snapshot,{confirmed:true});
  },
  async removeDiagnostic(id,revisions){
   ensure(id!==CANARY_ID&&id!==VERSION_CANARY_ID&&Array.isArray(revisions)&&revisions.length<=32,'Invalid diagnostic cleanup');
   const keys=revisions.map(r=>versionKey(id,r));
   for(const k of keys)await bucket.delete(k);
   for(const k of keys)if(await bucket.get(k))return false;
   return true;
  }
 };
}
// Destructive checks only on a fresh, randomly named temporary fixture.
export async function versionedRecoveryDiagnostics(db,bucket){
 const id='test-'+crypto.randomUUID(),store=serverSave(db,{archiveThreshold:1});
 const head=externalBackup(bucket),versions=versionedExternalBackup(bucket),revisions=[0,1,2];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const rejected=async f=>{try{await f();return false}catch{return true}};
 const copies=[];
 let checks,clean=false;
 await store.init();
 ensure(!await bucket.get(key(id)),'Diagnostic head already exists');
 for(const r of revisions)ensure(!await bucket.get(versionKey(id,r)),'Diagnostic version already exists');
 ensure(await store.create(id,externalFixture()),'Diagnostic ID already exists');
 try{
  for(const r of revisions){
   if(r)ensure((await store.commit(id,r-1,9+r,r===1?{kind:'observe'}:{kind:'wait',minutes:1})).status==='committed','Synthetic turn failed');
   ensure((await versions.sync(db,id)).status==='backed-up','Version not written');
   await head.sync(db,id);
   copies.push(await versions.read(id,r));
  }
  const expected=await store.exportExternal(id),latest=copies[2],old=await versions.read(id,0);
  const repeat=await versions.sync(db,id);
  // Damage only the temporary mutable head, never a preexisting save.
  await bucket.put(key(id),'invalid diagnostic data');
  const corrupt=await rejected(()=>head.read(id));
  const independent=same((await versions.read(id,2)).snapshot,expected);
  const refusedExisting=await rejected(()=>versions.restore(db,id,{confirmed:true,revision:2,checksum:latest.checksum}));
  await store.remove(id);
  const lost=await store.inspect(id)===null;
  const denied=await rejected(()=>versions.restore(db,id,{revision:2,checksum:latest.checksum}));
  const wrong=await rejected(()=>versions.restore(db,id,{confirmed:true,revision:2,checksum:old.checksum}));
  const missing=await rejected(()=>versions.restore(db,id,{confirmed:true,revision:3,checksum:latest.checksum}));
  await versions.restore(db,id,{confirmed:true,revision:2,checksum:latest.checksum});
  const exact=same(await store.exportExternal(id),expected);
  const duplicate=await store.commit(id,1,11,{kind:'wait',minutes:50});
  const next=await store.commit(id,2,12,{kind:'wait',minutes:1});
  checks={retained:copies.every((v,i)=>v.snapshot.revision===i)&&same(old.snapshot,copies[0].snapshot)&&same((await versions.read(id,1)).snapshot,copies[1].snapshot),idempotent:repeat.status==='unchanged',corrupt,independent,nonOverwrite:refusedExisting,lost,confirmation:denied&&wrong&&missing,exact,continued:duplicate.status==='duplicate'&&next.status==='committed'};
 }finally{
  const results=await Promise.allSettled([store.remove(id),head.removeDiagnostic(id),versions.removeDiagnostic(id,revisions)]);
  clean=results.every(r=>r.status==='fulfilled'&&r.value===true);
 }
 return {...checks,clean};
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

// Bounded automatic revision series, separate from the existing health canary.
// The R2 catalog is reconstructed from the objects themselves, without D1.
const AUTO_REVISIONS=3,AUTO_SLOT=15*60*1000;
export async function automaticVersionCatalog(env){
 if(env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||env.MLW_EXTERNAL_VERSIONS!=='enabled'||!env.BACKUP_BUCKET)return {status:'disabled',entries:[]};
 const bucket=env.BACKUP_BUCKET,versions=versionedExternalBackup(bucket);
 ensure(typeof bucket.list==='function','R2 listing unavailable');
 const prefix=versionKey(VERSION_CANARY_ID,0).replace(/rev-0\.json$/,''),keys=new Map(),cursors=new Set();
 let cursor,pages=0;
 do{
  ensure(++pages<=8,'Catalog pagination limit');
  const page=await bucket.list({prefix,limit:16,...(cursor?{cursor}:{})});
  ensure(Array.isArray(page.objects)&&typeof page.truncated==='boolean','Invalid catalog page');
  for(const obj of page.objects){
   ensure(typeof obj.key==='string'&&obj.key.startsWith(prefix),'Unexpected catalog key');
   const m=/^rev-(0|[1-9]\d*)\.json$/.exec(obj.key.slice(prefix.length));
   ensure(m&&integer(Number(m[1]))&&Number(m[1])<AUTO_REVISIONS&&!keys.has(Number(m[1])),'Unexpected or duplicate catalog revision');
   keys.set(Number(m[1]),obj);
  }
  cursor=undefined;
  if(page.truncated){ensure(typeof page.cursor==='string'&&page.cursor&&!cursors.has(page.cursor),'Invalid catalog cursor');cursor=page.cursor;cursors.add(cursor)}
 }while(cursor);
 const entries=[];
 for(let revision=0;revision<AUTO_REVISIONS;revision++){
  if(!keys.has(revision)){entries.push({revision,status:'missing'});continue}
  try{
   const saved=await versions.read(VERSION_CANARY_ID,revision);
   ensure(saved,'Listed revision unavailable');
   entries.push({revision,status:'verified',checksum:saved.checksum,bytes:keys.get(revision).size});
  }catch{entries.push({revision,status:'unverified'})}
 }
 const verified=entries.filter(e=>e.status==='verified').length;
 return {status:verified===AUTO_REVISIONS?'ready':entries.some(e=>e.status==='unverified')?'unverified':keys.size?'incomplete':'empty',entries,verified,listed:keys.size};
}

export async function scheduledVersionBackup(env,scheduledTime,{knownIndependent=false}={}){
 if(env.MLW_EXTERNAL_SYNTHETIC!=='enabled'||env.MLW_EXTERNAL_VERSIONS!=='enabled'||!env.BACKUP_BUCKET)return {status:'disabled'};
 ensure(integer(scheduledTime),'Invalid synthetic version schedule');
 const request=Math.floor(scheduledTime/AUTO_SLOT),id=VERSION_CANARY_ID;
 const source=serverSave(env.DB,{archiveThreshold:1}),versions=versionedExternalBackup(env.BACKUP_BUCKET);
 const catalog=await automaticVersionCatalog(env);
 ensure(catalog.status!=='unverified','Unverified immutable backup');
 await source.init();
 const existing=await source.inspect(id);
 // A remaining external revision is evidence of an existing history; never
 // regenerate D1 or implicitly fall back when that history is missing.
 if(!existing&&(catalog.listed||knownIndependent))return {status:'recovery-required'};
 if(!existing)ensure(await source.create(id,externalFixture()),'Synthetic version creation conflict');
 let current=await source.exportExternal(id);
 ensure(current.revision<AUTO_REVISIONS,'Unexpected automatic version revision');
 ensure(catalog.entries.every(e=>e.revision<=current.revision||e.status==='missing'),'External version newer than D1');
 ensure(catalog.entries.filter(e=>e.revision<current.revision).every(e=>e.status==='verified'),'Previous immutable revision missing');
 const known=catalog.entries[current.revision];
 if(known.status==='verified'){
  const checksum=JSON.parse(await pack(id,current)).checksum;
  ensure(checksum===known.checksum,'D1 conflicts with immutable revision');
 }else await versions.sync(env.DB,id);
 // A new accepted artificial turn is not allowed until its predecessor
 // has an independently verified copy. Repeated slots cannot advance time.
 if(current.revision<AUTO_REVISIONS-1&&request>current.request){
  const result=await source.commit(id,current.revision,request,current.revision===0?{kind:'observe'}:{kind:'wait',minutes:1});
  ensure(['committed','duplicate'].includes(result.status),'Automatic synthetic turn conflict');
  await versions.sync(env.DB,id);
  current=await source.exportExternal(id);
 }
 return {status:current.revision===AUTO_REVISIONS-1?'complete':'in-progress',revision:current.revision};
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
