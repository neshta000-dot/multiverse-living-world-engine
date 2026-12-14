// Build only from the checked-out GitHub repository, never player-provided data.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {RELEASE,validVersion,compareVersions} from './release-policy.js';
const dir=dirname(fileURLToPath(import.meta.url));
const root=process.env.MLW_RELEASE_ROOT?resolve(process.env.MLW_RELEASE_ROOT):resolve(dir,'..');
const load=path=>readFileSync(resolve(root,path));
const check=(condition,msg)=>{if(!condition)throw Error(msg)};
const hash=b=>createHash('sha256').update(b).digest('hex');
check(validVersion(RELEASE.version)&&RELEASE.schema===1&&['PATCH','MINOR','MAJOR'].includes(RELEASE.type),'Unsupported adapter contract');
const prefix='releases/v'+RELEASE.version+'/';
const manifest=load(prefix+'manifest.json');
const channel=load('channels/stable.json');
const m=JSON.parse(manifest), c=JSON.parse(channel);
const rules=load(prefix+'engine.md'), config=load(prefix+'config.json');
const cfg=JSON.parse(config);
check(m.engine_id==='multiverse-living-world-engine'&&m.channel==='stable'&&m.version===RELEASE.version&&m.release_sequence===RELEASE.sequence&&m.update_type===RELEASE.type&&m.core_lock===true,'Unexpected installed manifest');
check(m.package===prefix+'engine.md'&&m.config===prefix+'config.json','Unexpected release paths');
check(hash(rules)===m.sha256&&hash(config)===m.config_sha256&&m.sha256===RELEASE.engineHash&&m.config_sha256===RELEASE.configHash,'Stable bundle integrity check failed');
check(cfg.modules.length===RELEASE.modules&&cfg.modules.reduce((n,x)=>n+Object.keys(x.parameters).length,0)===RELEASE.parameters,'Unexpected locked configuration');
check(c.engine_id===m.engine_id&&c.channel==='stable'&&validVersion(c.version)&&compareVersions(c.version,m.version)>=0,'Unexpected Stable channel');
if(c.version===m.version)check(c.sha256===m.sha256&&c.config_sha256===m.config_sha256&&c.package===m.package&&c.config===m.config&&c.core_lock===true,'Channel/release conflict');
// Reviewed migrations must match the published migration descriptor; never execute remote scripts.
check(RELEASE.transitions.length<=1,'Only one direct reviewed transition supported');
for(const t of RELEASE.transitions){
 check(validVersion(t.from)&&compareVersions(t.from,RELEASE.version)<0&&t.from===m.previous_version&&t.fromSchema===1,'Unsupported transition');
 check(['compatible','major'].includes(t.kind)&&typeof t.requiresConsent==='boolean','Invalid migration policy');
 const migrationPath='migrations/'+t.from+'-to-'+RELEASE.version+'.json';
 check(m.migration===migrationPath,'Migration descriptor path mismatch');
 const d=JSON.parse(load(migrationPath));
 check(d.from_version===t.from&&d.to_version===RELEASE.version&&d.requires_full_backup===true&&d.requires_verified_package_and_config===true&&d.core_config_sha256===RELEASE.configHash&&d.retroactive_changes===false,'Unreviewed migration descriptor');
 check(t.requiresConsent||(!d.requires_player_consent&&m.automatic_update_allowed===true&&m.update_type!=='MAJOR'&&t.kind==='compatible'),'Consent required by release');
}
const payload=Object.fromEntries(Object.entries({manifest,channel,rules,config}).map(([k,v])=>[k,v.toString('base64')]));
writeFileSync(resolve(dir,'stable-bundle.js'),'// Generated from the checked-out repository by build-stable.js.\nexport default '+JSON.stringify(payload)+';\n');
console.log('Verified and embedded Stable v'+RELEASE.version);
