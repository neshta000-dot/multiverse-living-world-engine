// Read-only, synthetic-only diagnostics. No release or story activation.
import {backupHealth,isolatedTarget} from './backup-health.js';
import {automaticVersionCatalog} from './external-backup.js';
import {independentMirrorCatalog} from './independent-backup.js';

const safeRead=async operation=>{try{return await operation()}catch{return null}};
const complete=c=>c?.status==='ready'&&c.entries?.length===3&&[0,1,2].every(i=>
 c.entries[i]?.revision===i&&c.entries[i].status==='verified'&&/^[a-f0-9]{64}$/.test(c.entries[i].checksum));
export function matchingCanaryCatalogs(a,b){
 return complete(a)&&complete(b)&&a.entries.every((e,i)=>e.checksum===b.entries[i].checksum&&e.bytes===b.entries[i].bytes);
}
export async function releaseReadiness(env,verifyPackage,now=Date.now()){
 const [pkg,health,r2,target]=await Promise.all([
  safeRead(verifyPackage),safeRead(()=>backupHealth(env,now)),
  safeRead(()=>automaticVersionCatalog(env)),safeRead(()=>isolatedTarget(env,{readOnly:true}))
 ]);
 const mirror=target?await safeRead(()=>independentMirrorCatalog(env)):null;
 return {
  packageVerified:pkg===true,dayVerified:health?.ready24===true,
  historicalMissing:health?.status==='observed'?health.missing:null,
  r2Verified:complete(r2)===true,recoveryIsolated:!!target,
  mirrorVerified:complete(mirror)===true,catalogsMatch:matchingCanaryCatalogs(r2,mirror)===true,
  // Current application deliberately has no production gameplay route or
  // production story storage. Never infer release readiness from canaries.
  publicReleaseReady:false
 };
}
export function readinessText(r){
 const checks=[
  ['Целостность установленного пакета',r.packageVerified],
  ['96 завершённых интервалов резервирования за последние 24 ч',r.dayVerified],
  ['Три ревизии искусственного персонажа в R2',r.r2Verified],
  ['Изоляция резервной базы D1',r.recoveryIsolated],
  ['Три ревизии в независимой D1',r.mirrorVerified],
  ['Совпадение контрольных сумм и размеров версий R2 и D1',r.catalogsMatch]
 ];
 return 'Только чтение технических данных искусственного контрольного персонажа.\n\n'+
  checks.map(([name,ok])=>(ok?'✅ ':'⏳ Не подтверждено: ')+name).join('\n')+
  '\nИсторические пропуски: '+(r.historicalMissing??'неизвестно')+
  '\n\nВнешний HTTP-мониторинг: результаты проверяются в GitHub Actions, здесь не подтверждаются.'+
  '\nАвтономное восстановление вне Cloudflare: требуется отдельное подтверждение.'+
  '\n\n🔒 Публичный игровой релиз не готов: запуск истории и серверное хранение реальных игровых ходов ещё не подключены. Личная история не запущена.';
}
