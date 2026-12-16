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
 check(ref&&Object.keys(ref).length===(ref.index?5:4)&&count(ref.pages)&&count(ref.groups)&&count(ref.bytes)&&
  (ref.pages===0?ref.root===''&&ref.groups===0&&ref.bytes===0:hex(ref.root)&&ref.groups>0&&ref.bytes>0));
 if(ref.index){
  const i=ref.index;check(Object.keys(i).length===3&&hex(i.root)&&count(i.pages)&&i.pages>0&&i.base&&!i.base.index);
  validateArchiveRef(i.base);check(i.base.pages<ref.pages&&i.base.groups<ref.groups&&i.base.bytes<ref.bytes);
 }
}
// Serialize without altering the exact JSON representation, recording UTF-8
// byte offsets for each event. No body text is duplicated in the index.
function indexedSegment(groups){
 const pieces=[],entries=[];let length=0;
 const add=x=>{pieces.push(x);length+=encoder.encode(x).length};
 add('[');
 for(const [g,group] of groups.entries()){
  if(g)add(',');add('{');let k=0;
  for(const [key,value] of Object.entries(group)){
   if(value===undefined)continue;
   if(k++)add(',');add(JSON.stringify(key)+':');
   if(key!=='records'){add(JSON.stringify(value));continue}
   add('[');
   for(const [j,r] of value.entries()){
    if(j)add(',');const offset=length;add(JSON.stringify(r));
    entries.push([r.id,r.version,r.visibility,offset,length-offset]);
   }
   add(']');
  }
  add('}');
 }
 add(']');const serialized=pieces.join('');check(serialized===JSON.stringify(groups));
 return {bytes:encoder.encode(serialized),entries};
}
async function split(id,bytes,prev,firstFlag,nextFlag){
 const writes=[];
 for(let start=0;start<bytes.length;){
  let end=Math.min(start+ARCHIVE_PAGE_BYTES,bytes.length);
  while(end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;
  const data=decoder.decode(bytes.subarray(start,end)),first=start===0?firstFlag:nextFlag;
  const key=await hash(id,prev,first,data);
  writes.push({hash:key,prev,start:first,data});prev=key;start=end;
 }
 return writes;
}
// Both chains are immutable and committed by the same snapshot checksum.
// A legacy prefix stays readable; new segments get an index immediately.
export async function appendArchive(id,prior,groups){
 const ref={...(prior??empty())};validateArchiveRef(ref);check(Array.isArray(groups));
 if(!groups.length)return {ref,writes:[]};
 const {bytes,entries}=indexedSegment(groups);
 if(bytes.length>40*(ARCHIVE_PAGE_BYTES-3))return null;
 const data=await split(id,bytes,ref.root,1,0);
 const base=prior?.index?.base??(prior??empty());
 const catalog={prev:ref.root,pages:data.map(p=>[p.hash,encoder.encode(p.data).length]),groups:groups.length,bytes:bytes.length,entries};
 const metadata=await split(id,encoder.encode(JSON.stringify(catalog)),prior?.index?.root??'',3,2);
 // Keep the existing atomic write budget including index rows.
 if(data.length+metadata.length>40)return null;
 ref.root=data.at(-1).hash;ref.pages+=data.length;ref.groups+=groups.length;ref.bytes+=bytes.length;
 ref.index={root:metadata.at(-1).hash,pages:(prior?.index?.pages??0)+metadata.length,base};
 validateArchiveRef(ref);return {ref,writes:[...data,...metadata]};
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

// Select latest or exact versions of a bounded set of IDs. The catalog chain
// proves branch membership from the checksummed snapshot. Only matching body
// pages are fetched; unrelated payloads are intentionally not audited here.
export async function selectArchive(db,table,id,ref,queries,{visibleOnly=true}={}){
 validateArchiveRef(ref);
 check(Array.isArray(queries)&&queries.length<=16&&queries.every(q=>q&&typeof q.id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(q.id)&&(q.version===undefined||Number.isSafeInteger(q.version)&&q.version>0)));
 const found=queries.map(()=>null),stats={indexPages:0,dataPages:0,legacyPages:0,bodyBytes:0};
 const accept=(r,i)=>{const q=queries[i];if(r.id===q.id&&(q.version===undefined||r.version===q.version)&&(!visibleOnly||r.visibility==='player')&&(!found[i]||r.version>found[i].version))found[i]=r};
 const legacy=async base=>{
  if(!base.pages||!queries.length)return;
  const groups=await readArchive(db,table,id,base);stats.legacyPages+=base.pages;stats.bodyBytes+=base.bytes;
  for(const g of groups)for(const r of g.records)for(let i=0;i<queries.length;i++)accept(r,i);
 };
 if(!queries.length)return {records:found,stats};
 if(!ref.index){await legacy(ref);return {records:found,stats}}
 const candidates=queries.map(()=>null);
 await scanCatalog(db,table,id,ref,stats,(e,c)=>{
  for(let i=0;i<queries.length;i++){
   const q=queries[i],old=candidates[i];
   if(e[0]===q.id&&(q.version===undefined||q.version===e[1])&&(!visibleOnly||e[2]==='player')&&(!old||e[1]>old.entry[1]))candidates[i]={entry:e,pages:c.pages,prev:c.prev};
  }
 });
 const cache=new Map();
 for(const [i,c] of candidates.entries())if(c)accept(await fetchEntry(db,table,id,c,cache,stats),i);
 await legacy(ref.index.base);return {records:found,stats};
}

async function scanCatalog(db,table,id,ref,stats,visit){
 let cursor=ref.index.root,bodyRoot=ref.root,remainingPages=ref.pages,remainingGroups=ref.groups,remainingBytes=ref.bytes,segment=[];
 while(cursor){
  const limit=Math.min(8,ref.index.pages-stats.indexPages);check(limit>0);
  const rows=(await db.prepare('WITH RECURSIVE chain(h,depth) AS (SELECT ?,0 UNION ALL SELECT a.prev,c.depth+1 FROM '+table+" a JOIN chain c ON a.hash=c.h WHERE a.test_id=? AND a.prev<>'' AND c.depth+1<?) SELECT a.hash,a.prev,a.start,a.data FROM chain c JOIN "+table+' a ON a.hash=c.h WHERE a.test_id=? ORDER BY c.depth').bind(cursor,id,limit,id).all()).results;
  check(rows.length===limit);
  for(const r of rows){
   check(r.hash===cursor&&hex(r.hash)&&(r.prev===''||hex(r.prev))&&[2,3].includes(r.start)&&typeof r.data==='string');
   const n=encoder.encode(r.data).length;check(n>0&&n<=ARCHIVE_PAGE_BYTES&&await hash(id,r.prev,r.start,r.data)===r.hash);
   stats.indexPages++;segment.push(r.data);cursor=r.prev;
   if(r.start!==3)continue;
   const c=JSON.parse(segment.reverse().join(''));segment=[];
   check(c&&Array.isArray(c.pages)&&c.pages.length>0&&c.pages.length<=40&&c.pages.every(p=>Array.isArray(p)&&p.length===2&&hex(p[0])&&count(p[1])&&p[1]>0&&p[1]<=ARCHIVE_PAGE_BYTES)&&c.pages.at(-1)[0]===bodyRoot&&(c.prev===''||hex(c.prev))&&count(c.bytes)&&c.bytes===c.pages.reduce((a,p)=>a+p[1],0)&&count(c.groups)&&c.groups>0&&Array.isArray(c.entries));
   let end=0;
   for(const e of c.entries){
    check(Array.isArray(e)&&e.length===5&&typeof e[0]==='string'&&Number.isSafeInteger(e[1])&&e[1]>0&&['player','hidden'].includes(e[2])&&count(e[3])&&count(e[4])&&e[4]>0&&e[3]>=end&&e[3]+e[4]<=c.bytes);end=e[3]+e[4];
    visit(e,c);

   }
   bodyRoot=c.prev;remainingPages-=c.pages.length;remainingGroups-=c.groups;remainingBytes-=c.bytes;
   check(remainingPages>=0&&remainingGroups>=0&&remainingBytes>=0);
  }
 }
 const base=ref.index.base;
 check(!segment.length&&stats.indexPages===ref.index.pages&&bodyRoot===base.root&&remainingPages===base.pages&&remainingGroups===base.groups&&remainingBytes===base.bytes);
}
async function fetchEntry(db,table,id,c,cache,stats){
const [key,version,visibility,offset,length]=c.entry;
  const pieces=[];let pos=0;
  for(const [j,[h,n]] of c.pages.entries()){
   if(pos<offset+length&&pos+n>offset){
    let b=cache.get(h);
    if(!b){
     const p=await db.prepare('SELECT hash,prev,start,data FROM '+table+' WHERE test_id=? AND hash=?').bind(id,h).first();
     check(p&&p.hash===h&&p.prev===(j?c.pages[j-1][0]:c.prev)&&p.start===(j?0:1)&&typeof p.data==='string');
     b=encoder.encode(p.data);check(b.length===n&&await hash(id,p.prev,p.start,p.data)===h);cache.set(h,b);stats.dataPages++;stats.bodyBytes+=n;
    }
    pieces.push(b.subarray(Math.max(0,offset-pos),Math.min(n,offset+length-pos)));
   }
   pos+=n;
  }
  const raw=new Uint8Array(length);let at=0;for(const p of pieces){raw.set(p,at);at+=p.length}check(at===length);
  const r=JSON.parse(decoder.decode(raw));check(r.id===key&&r.version===version&&r.visibility===visibility);return r;
}

// A complete authenticated key catalog, plus exact bodies for every known
// NPC record and the previous turn. No private material leaves simulation.
// Return null for a legacy prefix or a dense projection (full-read fallback).
export async function projectArchive(db,table,id,ref,known,turn){
 validateArchiveRef(ref);
 if(!ref.index||ref.index.base.pages||ref.index.pages>256)return null;
 const stats={indexPages:0,dataPages:0,legacyPages:0,bodyBytes:0};
 const keys=[],selected=[],needed=new Set();
 let lastSegment=null,segment=null;
 await scanCatalog(db,table,id,ref,stats,(e,c)=>{
  if(c!==lastSegment){segment=[];selected.push(segment);lastSegment=c;}
  const [id,version,visibility,offset,length]=e;
  keys.push({id,version,visibility});
  if(!known.has(id)&&!id.startsWith('turn-'+turn+'-'))return;
  segment.push({entry:e,pages:c.pages,prev:c.prev});
  let pos=0;for(const [h,n] of c.pages){if(pos<offset+length&&pos+n>offset)needed.add(h);pos+=n;}
 });
 if(needed.size>32||needed.size>=ref.pages)return null;
 const cache=new Map(),context=[];
 for(const items of selected.reverse())for(const item of items)context.push(await fetchEntry(db,table,id,item,cache,stats));
 return {keys,context,stats:{...stats,totalPages:ref.pages}};
}

// Verify the index independently of the full body audit.
export async function verifyArchiveIndex(db,table,id,ref){
 validateArchiveRef(ref);if(ref.index)await scanCatalog(db,table,id,ref,{indexPages:0},()=>{});
}
