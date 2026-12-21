// Portable, synthetic-only archive. No Cloudflare credentials or user profiles.
import {exportIndependentRevisions} from './independent-backup.js';
import {decodeExternalSnapshot,VERSION_CANARY_ID} from './external-backup.js';
import {serverSave} from './server-save.js';
import {RELEASE} from './release-policy.js';
export const MAX_PORTABLE_BYTES=16*1024*1024;
const FORMAT='mlw-portable-synthetic-v1',enc=new TextEncoder();
const ensure=(v,m)=>{if(!v)throw Error(m)};
const hashOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export async function portableHash(body){
 ensure(typeof body==='string'&&enc.encode(body).length<=MAX_PORTABLE_BYTES,'Portable archive capacity exceeded');
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(body))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function verifyPortableBackup(body,fileChecksum){
 ensure(hashOk(fileChecksum)&&await portableHash(body)===fileChecksum,'Portable file checksum mismatch');
 const archive=JSON.parse(body);
 ensure(archive.format===FORMAT&&archive.engineVersion===RELEASE.version&&archive.source===VERSION_CANARY_ID&&Array.isArray(archive.entries)&&archive.entries.length===3,'Unsupported portable archive');
 const entries=[];
 for(let revision=0;revision<3;revision++){
  const e=archive.entries[revision];
  ensure(e?.revision===revision&&hashOk(e.checksum),'Invalid portable revision');
  const saved=await decodeExternalSnapshot(VERSION_CANARY_ID,e.body);
  ensure(saved.checksum===e.checksum&&saved.snapshot.revision===revision,'Portable revision mismatch');
  entries.push({revision,checksum:e.checksum,snapshot:saved.snapshot});
 }
 return {engineVersion:archive.engineVersion,fileChecksum,entries};
}
export async function buildPortableBackup(env){
 const entries=await exportIndependentRevisions(env);
 const body=JSON.stringify({format:FORMAT,engineVersion:RELEASE.version,source:VERSION_CANARY_ID,entries});
 const fileChecksum=await portableHash(body);
 await verifyPortableBackup(body,fileChecksum);
 return {body,fileChecksum,bytes:enc.encode(body).length};
}
export async function restorePortableRevision(db,body,{fileChecksum,revision,revisionChecksum,confirmed}={}){
 ensure(confirmed===true&&Number.isInteger(revision)&&revision>=0&&revision<3&&hashOk(revisionChecksum),'Exact synthetic restore confirmation required');
 const verified=await verifyPortableBackup(body,fileChecksum),selected=verified.entries[revision];
 ensure(selected.checksum===revisionChecksum,'Selected revision checksum mismatch');
 const store=serverSave(db,{archiveThreshold:1});
 await store.init();
 await store.importExternal(VERSION_CANARY_ID,selected.snapshot,{confirmed:true});
 const restored=await store.exportExternal(VERSION_CANARY_ID);
 ensure(JSON.stringify(restored)===JSON.stringify(selected.snapshot),'Restored snapshot differs');
 return {revision,checksum:revisionChecksum,exact:true};
}
