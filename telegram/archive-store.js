// Synthetic append-only archive. The root commits to an ordered hash chain;
// each segment is a JSON array of complete archive groups, split by UTF-8 bytes.
// No historical page is rewritten by another turn or a rewind.
export const SANDBOX_ARCHIVE='mlw_sandbox_archive_v1';
export const DIAGNOSTIC_ARCHIVE='mlw_save_diagnostic_archive_v1';
export const ARCHIVE_PAGE_BYTES=256000;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const check=(v)=>{if(!v)throw Error('Invalid synthetic archive')};
const empty=()=>({root:'',pages:0,groups:0,bytes:0});
export const archiveSchema=table=>'CREATE TABLE IF NOT EXISTS '+table+' (test_id TEXT NOT NULL, hash TEXT NOT NULL, prev TEXT NOT NULL, start INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(test_id,hash))';
async function hash(id,prev,start,data){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify([id,prev,start,data])))),x=>x.toString(16).padStart(2,'0')).join('');
}
export function validateArchiveRef(ref){
 check(ref&&Object.keys(ref).length===4&&count(ref.pages)&&count(ref.groups)&&count(ref.bytes)&&
  (ref.pages===0?ref.root===''&&ref.groups===0&&ref.bytes===0:hex(ref.root)&&ref.groups>0&&ref.bytes>0));
}
// Work per write is bounded, not the sum of archived data across commits.
export async function appendArchive(id,prior,groups){
 const ref={...(prior??empty())};validateArchiveRef(ref);check(Array.isArray(groups));
 if(!groups.length)return {ref,writes:[]};
 const bytes=encoder.encode(JSON.stringify(groups)),writes=[];
 if(bytes.length>40*(ARCHIVE_PAGE_BYTES-3))return null;
 for(let start=0;start<bytes.length;){
  let end=Math.min(start+ARCHIVE_PAGE_BYTES,bytes.length);
  while(end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;
  const data=decoder.decode(bytes.subarray(start,end)),first=start===0?1:0,prev=ref.root;
  const key=await hash(id,prev,first,data);
  writes.push({hash:key,prev,start:first,data});
  ref.root=key;ref.pages++;start=end;
 }
 ref.groups+=groups.length;ref.bytes+=bytes.length;validateArchiveRef(ref);
 return {ref,writes};
}
export async function readArchive(db,table,id,ref){
 validateArchiveRef(ref);if(!ref.pages)return [];
 // Read in bounded pages; the chain comes from the authenticated root, not
 // chronological guesses or all rows including abandoned branches.
 let cursor=ref.root,processed=0,bytes=0,segment=[],segments=[];
 while(cursor){
  const limit=Math.min(8,ref.pages-processed);check(limit>0);
  const rows=(await db.prepare('WITH RECURSIVE chain(h,depth) AS (SELECT ?,0 UNION ALL SELECT a.prev,c.depth+1 FROM '+table+' a JOIN chain c ON a.hash=c.h WHERE a.test_id=? AND a.prev<>\'\' AND c.depth+1<?) SELECT a.hash,a.prev,a.start,a.data FROM chain c JOIN '+table+' a ON a.hash=c.h WHERE a.test_id=? ORDER BY c.depth').bind(cursor,id,limit,id).all()).results;
  check(rows.length===limit);
  for(const r of rows){
   check(r.hash===cursor&&hex(r.hash)&&(r.prev===''||hex(r.prev))&&[0,1].includes(r.start)&&typeof r.data==='string');
   const length=encoder.encode(r.data).length;check(length>0&&length<=ARCHIVE_PAGE_BYTES&&await hash(id,r.prev,r.start,r.data)===r.hash);
   bytes+=length;processed++;segment.push(r.data);cursor=r.prev;
   check(bytes<=ref.bytes);
   if(r.start){const groups=JSON.parse(segment.reverse().join(''));check(Array.isArray(groups)&&groups.length>0&&groups.every(g=>g&&typeof g.summary==='string'&&Array.isArray(g.records)));segments.push(groups);segment=[];}
  }
 }
 check(processed===ref.pages&&bytes===ref.bytes&&!segment.length);
 const result=[];for(let i=segments.length-1;i>=0;i--)for(const group of segments[i])result.push(group);
 check(result.length===ref.groups);
 return result;
}
