// Independent of R2 and the primary D1. Only the fixed synthetic version
// canary is mirrored. No user records, personal story, or sandbox are read.
import {isolatedTarget} from './backup-health.js';
import {VERSION_CANARY_ID,CANARY_ID,versionedExternalBackup,encodeExternalSnapshot,decodeExternalSnapshot,scheduledVersionBackup} from './external-backup.js';
import {serverSave} from './server-save.js';
const HEAD='mlw_independent_mirror_v1',PARTS='mlw_independent_mirror_parts_v1';
const MAX=16*1024*1024,PART_BYTES=512000,COUNT=3,SLOT=900000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const ensure=(v,m)=>{if(!v)throw Error(m)};
const revOk=r=>Number.isInteger(r)&&r>=0&&r<COUNT;
const hashOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const enabled=env=>env.MLW_EXTERNAL_SYNTHETIC==='enabled'&&env.MLW_EXTERNAL_VERSIONS==='enabled'&&env.MLW_INDEPENDENT_MIRROR==='enabled';
const tableExists=async(db,name)=>!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();
async function manifest(db,revision){
 ensure(revOk(revision),'Invalid mirror revision');
 const hasHead=await tableExists(db,HEAD),hasParts=await tableExists(db,PARTS);
 ensure(hasHead===hasParts,'Incomplete mirror schema');
 if(!hasHead)return null;
 return await db.prepare('SELECT revision,checksum,bytes,parts FROM '+HEAD+' WHERE revision=?').bind(revision).first()??null;
}
async function init(db){
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS '+HEAD+' (revision INTEGER PRIMARY KEY CHECK(revision BETWEEN 0 AND 2), checksum TEXT NOT NULL, bytes INTEGER NOT NULL, parts INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS '+PARTS+' (revision INTEGER NOT NULL, checksum TEXT NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(revision,checksum,part))')
 ]);
}
async function read(db,revision){
 const head=await manifest(db,revision);
 if(!head)return null;
 ensure(head.revision===revision&&hashOk(head.checksum)&&Number.isInteger(head.bytes)&&head.bytes>0&&head.bytes<=MAX&&Number.isInteger(head.parts)&&head.parts>=1&&head.parts<=Math.ceil(MAX/(PART_BYTES-3)),'Invalid mirror manifest');
 const {results}=await db.prepare('SELECT part,body FROM '+PARTS+' WHERE revision=? AND checksum=? ORDER BY part').bind(revision,head.checksum).all();
 ensure(results.length===head.parts&&results.every((p,i)=>p.part===i&&typeof p.body==='string'&&enc.encode(p.body).length<=PART_BYTES),'Missing or invalid mirror parts');
 const body=results.map(p=>p.body).join('');
 ensure(enc.encode(body).length===head.bytes,'Mirror byte length mismatch');
 const saved=await decodeExternalSnapshot(VERSION_CANARY_ID,body);
 ensure(saved.snapshot.revision===revision&&saved.checksum===head.checksum,'Mirror revision or checksum mismatch');
 return {...saved,bytes:head.bytes,parts:head.parts};
}
async function copy(db,revision,saved){
 ensure(revOk(revision)&&saved.snapshot.revision===revision&&hashOk(saved.checksum),'Invalid source revision');
 const existing=await read(db,revision);
 if(existing){ensure(existing.checksum===saved.checksum,'Immutable mirror conflict');return 'unchanged'}
 const body=await encodeExternalSnapshot(VERSION_CANARY_ID,saved.snapshot);
 const verified=await decodeExternalSnapshot(VERSION_CANARY_ID,body),bytes=enc.encode(body);
 ensure(verified.checksum===saved.checksum&&bytes.length<=MAX,'Mirror checksum or capacity mismatch');
 const parts=[];
 for(let start=0;start<bytes.length;){
  let end=Math.min(start+PART_BYTES,bytes.length);
  while(end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;
  parts.push(dec.decode(bytes.subarray(start,end)));start=end;
 }
 // Atomic immutable manifest plus parts. A competing different checksum
 // cannot insert parts under the winning manifest or replace its data.
 await db.batch([
  db.prepare('INSERT OR IGNORE INTO '+HEAD+' (revision,checksum,bytes,parts) VALUES (?,?,?,?)').bind(revision,saved.checksum,bytes.length,parts.length),
  ...parts.map((p,i)=>db.prepare('INSERT OR IGNORE INTO '+PARTS+' (revision,checksum,part,body) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM '+HEAD+' WHERE revision=? AND checksum=?)').bind(revision,saved.checksum,i,p,revision,saved.checksum))
 ]);
 const checked=await read(db,revision);
 ensure(checked&&checked.checksum===saved.checksum,'Mirror verification failed');
 return 'backed-up';
}
async function present(env){
 const db=await isolatedTarget(env,{readOnly:true});
 if(!db)return false;
 if(await tableExists(db,HEAD)){
  ensure(await tableExists(db,PARTS),'Mirror parts missing');
  return !!await db.prepare('SELECT revision FROM '+HEAD+' LIMIT 1').first()||!!await db.prepare('SELECT revision FROM '+PARTS+' LIMIT 1').first();
 }
 // An orphan table is not proof of data but is unexpected and blocks recreation.
 ensure(!await tableExists(db,PARTS),'Mirror manifest missing');
 return false;
}
export async function independentMirrorCatalog(env){
 if(!enabled(env)||!env.RECOVERY_DB)return {status:'disabled',entries:[],verified:0};
 const db=await isolatedTarget(env,{readOnly:true}),entries=[];
 for(let revision=0;revision<COUNT;revision++){
  try{const saved=db?await read(db,revision):null;entries.push(saved?{revision,status:'verified',checksum:saved.checksum,bytes:saved.bytes,parts:saved.parts}:{revision,status:'missing'})}
  catch{entries.push({revision,status:'unverified'})}
 }
 const verified=entries.filter(e=>e.status==='verified').length;
 return {status:verified===COUNT?'ready':entries.some(e=>e.status==='unverified')?'unverified':'incomplete',entries,verified};
}
// One new revision per 15-minute trigger at most, then rotate integrity
// audits. No data is deleted and no personal story is opened.
export async function syncIndependentMirror(env,scheduledTime){
 if(!enabled(env))return {status:'disabled'};
 ensure(Number.isSafeInteger(scheduledTime)&&scheduledTime>=0,'Invalid mirror schedule');
 const db=await isolatedTarget(env);
 await init(db);
 const versions=versionedExternalBackup(env.BACKUP_BUCKET);
 for(let revision=0;revision<COUNT;revision++){
  if(await manifest(db,revision))continue;
  const saved=await versions.read(VERSION_CANARY_ID,revision);
  if(!saved)return {status:'waiting',revision};
  return {status:await copy(db,revision,saved),revision};
 }
 const revision=Math.floor(scheduledTime/SLOT)%COUNT;
 const checked=await read(db,revision);
 ensure(checked,'Mirror revision missing');
 const external=await versions.read(VERSION_CANARY_ID,revision);
 ensure(external&&external.checksum===checked.checksum,'R2 and mirror differ');
 return {status:'verified',revision};
}
export async function scheduledVersionAndMirror(env,scheduledTime){
 // In the event that both primary D1 and R2 are empty, the mirror is
 // evidence of a prior save. Do not permit the version canary to regenerate.
 const knownIndependent=enabled(env)?await present(env):false;
 const result=await scheduledVersionBackup(env,scheduledTime,{knownIndependent});
 if(result.status==='recovery-required'){const failure=Error('Synthetic version recovery required');failure.recoveryRequired=true;throw failure;}
 if(enabled(env))await syncIndependentMirror(env,scheduledTime);
 return result;
}
// The target is a fresh disposable ID inside the already isolated recovery
// database. This path intentionally needs neither R2 nor the primary DB.
export async function independentRecoveryDiagnostics(env){
 ensure(enabled(env),'Mirror disabled');
 const db=await isolatedTarget(env,{readOnly:true});ensure(db,'Mirror not initialized');
 const catalog=await independentMirrorCatalog(env);ensure(catalog.status==='ready','Mirror not complete');
 const saved=await read(db,2),store=serverSave(db,{archiveThreshold:1}),id='test-'+crypto.randomUUID();
 ensure(id!==CANARY_ID&&id!==VERSION_CANARY_ID,'Invalid disposable ID');
 await store.init();ensure(await store.inspect(id)===null,'Diagnostic target exists');
 let created=false,checks;
 const reject=async f=>{try{await f();return false}catch{return true}};
 const restore=async({confirmed,revision,checksum})=>{
  ensure(confirmed===true&&revision===2&&checksum===saved.checksum,'Exact mirror selection required');
  const again=await read(db,revision);ensure(again&&again.checksum===checksum,'Mirror changed');
  return store.importExternal(id,again.snapshot,{confirmed:true});
 };
 try{
  const denied=await reject(()=>restore({revision:2,checksum:saved.checksum}));
  const wrong=await reject(()=>restore({confirmed:true,revision:2,checksum:'wrong'}));
  const empty=await store.inspect(id)===null;
  await restore({confirmed:true,revision:2,checksum:saved.checksum});created=true;
  const restored=await store.exportExternal(id);
  const exact=JSON.stringify(restored)===JSON.stringify(saved.snapshot);
  const existing=await reject(()=>restore({confirmed:true,revision:2,checksum:saved.checksum}));
  const dup=await store.commit(id,1,saved.snapshot.request,{kind:'observe'});
  const next=await store.commit(id,2,saved.snapshot.request+1,{kind:'wait',minutes:1});
  checks={independent:catalog.verified===COUNT,empty,confirmation:denied&&wrong,exact,nonOverwrite:existing,continued:dup.status==='duplicate'&&next.status==='committed',originalUnchanged:(await read(db,2)).checksum===saved.checksum};
 }finally{if(created)ensure(await store.remove(id),'Diagnostic cleanup failed')}
 return {...checks,cleanup:await store.inspect(id)===null};
}

// Read only the fixed, independently verified synthetic canary revisions.
export async function exportIndependentRevisions(env){
 ensure(enabled(env),'Mirror disabled');
 const db=await isolatedTarget(env,{readOnly:true});ensure(db,'Mirror not initialized');
 const entries=[];
 for(let revision=0;revision<COUNT;revision++){
  const saved=await read(db,revision);ensure(saved,'Mirror revision missing');
  const body=await encodeExternalSnapshot(VERSION_CANARY_ID,saved.snapshot);
  ensure((await decodeExternalSnapshot(VERSION_CANARY_ID,body)).checksum===saved.checksum,'Mirror export mismatch');
  entries.push({revision,checksum:saved.checksum,body});
 }
 return entries;
}
