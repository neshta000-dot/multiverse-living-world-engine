// Run on a computer independent of Cloudflare, using Node.js with node:sqlite.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {MAX_PORTABLE_BYTES,verifyPortableBackup,restorePortableRevision} from './portable-backup.js';
export function sqliteAdapter(sql){
 return {async batch(statements){sql.exec('BEGIN');try{const out=statements.map(s=>s.runSync());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}},
 prepare(q){let args=[];return {bind(...v){args=v;return this},runSync(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}}},async run(){return this.runSync()},async first(){return sql.prepare(q).get(...args)},async all(){return {results:sql.prepare(q).all(...args)}}}}};
}
async function main(args){
 const [action,file,fileChecksum,rev,revisionChecksum,output,confirm]=args;
 if(!((action==='verify'&&args.length===3)||(action==='restore'&&args.length===7&&confirm==='--confirm'&&/^[012]$/.test(rev))))throw Error('Usage: verify FILE FILE_SHA256 | restore FILE FILE_SHA256 REVISION REVISION_SHA256 NEW_SQLITE --confirm');
 const st=statSync(file);if(!st.isFile()||st.size>MAX_PORTABLE_BYTES)throw Error('Invalid archive file size');
 const body=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file));
 const verified=await verifyPortableBackup(body,fileChecksum);
 if(action==='verify'){
  console.log(JSON.stringify({engineVersion:verified.engineVersion,fileChecksum,entries:verified.entries.map(({revision,checksum})=>({revision,checksum}))},null,2));return;
 }
 if(verified.entries[Number(rev)].checksum!==revisionChecksum)throw Error('Selected revision checksum mismatch');
 // Refuse existing targets, including symlinks; never overwrite an existing file.
 closeSync(openSync(output,'wx',0o600));
 const sql=new DatabaseSync(output);
 try{console.log(JSON.stringify(await restorePortableRevision(sqliteAdapter(sql),body,{fileChecksum,revision:Number(rev),revisionChecksum,confirmed:true})))}
 finally{sql.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main(process.argv.slice(2)).catch(e=>{console.error('Recovery refused: '+e.message);process.exitCode=1});
