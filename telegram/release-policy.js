// Maintainer-reviewed adapter contract. Change only together with a reviewed Stable release.
export const RELEASE=Object.freeze({
 version:'1.0.4', sequence:5, type:'PATCH', schema:1,
 engineHash:'7f374edecfbc0a89ed82103b19be099d428b64746a88fb5a32754000efc445ba',
 configHash:'c4fcc14659ed3c1725deca607056bb64c312ed55b0fc7b70a1e524c64cc05cc4',
 modules:9, parameters:160,
 // No older Telegram player schemas are in production. Never infer a migration.
 // Future entries: {from:'1.0.4',fromSchema:1,kind:'compatible'|'major',requiresConsent:true|false}
 transitions:Object.freeze([])
});
export const validVersion=v=>typeof v==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
export function compareVersions(a,b){
 if(!validVersion(a)||!validVersion(b))throw Error('Invalid version');
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;
 return 0;
}
export function migrationDecision(s,release=RELEASE,explicit=false){
 const current=s.engine?.replace(/^V/,'');
 if(current===release.version&&s.schema===release.schema)return 'current';
 if(!validVersion(current)||compareVersions(current,release.version)>=0||!s.consentAt)return 'unsupported';
 const plan=release.transitions.find(t=>t.from===current&&t.fromSchema===s.schema);
 // Telegram draft schema 1 -> 1 is the only currently implemented data migration.
 if(!plan||!['compatible','major'].includes(plan.kind)||typeof plan.requiresConsent!=='boolean'||s.schema!==1||release.schema!==1)return 'unsupported';
 if(!s.sourceConsent)return 'source';
 if(s.updateMode==='manual'&&!explicit)return 'deferred';
 if(release.type==='MAJOR'||plan.kind==='major'||plan.requiresConsent||s.updateMode!=='auto')return 'confirm';
 return 'auto';
}
export function migratePlayer(s,release=RELEASE,confirmed=false){
 const decision=migrationDecision(s,release,true);
 if(decision!=='auto'&&!(decision==='confirm'&&confirmed))throw Error('Migration not authorized');
 const prior=s.migrationBackups||[];
 if(!Array.isArray(prior)||prior.length>=5)throw Error('Backup limit reached');
 // Preserve complete player/game state, excluding internal delivery/session markers and prior backups.
 const snapshot=Object.fromEntries(Object.entries(s).filter(([k])=>!['migrationBackups','recentUpdateIds','session','notifiedVersion','seenRelease'].includes(k)));
 return {...s,engine:'V'+release.version,schema:release.schema,
  migrationBackups:[...prior,{at:new Date().toISOString(),from:s.engine,to:'V'+release.version,state:structuredClone(snapshot)}],
  lastUpdate:null,seenRelease:release.version};
}
