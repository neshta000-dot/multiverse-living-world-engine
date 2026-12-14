// Bounded procedural research: authored components only, no model-generated facts.
import {activityExperience,refreshGoal} from './psychology.js';
const ok=v=>{if(!v)throw Error('Invalid technique research')};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(x)&&!['__proto__','prototype','constructor'].includes(x)&&!x.startsWith('mix-');
const keys=(x,a)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const uniq=a=>new Set(a).size===a.length;
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=32&&!/[\r\n]/.test(x);
const lookup=(xs,k)=>xs.find(x=>x.id===k);
export function composeTechnique(a,b,system,cap){
 if(!a||!b||!id(a.id)||!id(b.id)||a.id===b.id||!name(a.name)||!name(b.name)||a.system!==system||b.system!==system||!int(cap,1,100)||![a,b].every(t=>int(t.power,1,cap)&&int(t.cost,1,100))||a.cost+b.cost>100)return null;
 [a,b]=[a,b].sort((x,y)=>x.id<y.id?-1:1);
 return {id:'mix-'+a.id.length+'-'+a.id+'-'+b.id,name:'Сочетание: '+a.name+' + '+b.name,system,power:Math.min(cap,Math.max(a.power,b.power)+Math.floor(Math.min(a.power,b.power)/4)),cost:a.cost+b.cost};
}
export function validateResearch(w){
 const r=w.research;
 if(!r){ok(w.npcs.every(n=>n.research===undefined));return;}
 ok(keys(r,['system','maxPower','labs','catalog','minutes','effort','requiredControl'])&&(r.system===null||id(r.system))&&int(r.maxPower,0,100)&&(!r.system?r.maxPower===0:r.maxPower>0)&&int(r.minutes,1,120)&&int(r.effort,1,40)&&int(r.requiredControl,1,100));
 ok(Array.isArray(r.labs)&&uniq(r.labs)&&r.labs.every(l=>w.locations.some(x=>x.id===l)));
 ok(!w.combat||r.system===w.combat.rules.energySystem&&r.maxPower<=w.combat.rules.maxEnergyPower);
 ok(Array.isArray(r.catalog)&&r.catalog.length<=32&&uniq(r.catalog.map(t=>t.id))&&r.catalog.every(t=>keys(t,['id','name','system','power','cost','control','lineage'])&&id(t.id)&&name(t.name)&&t.system===r.system&&r.system!==null&&int(t.power,1,r.maxPower)&&int(t.cost,1,100)&&int(t.control,0,100)&&(t.lineage===null||id(t.lineage))));
 for(const n of w.npcs){
  const p=n.research;if(p===undefined)continue;
  ok(keys(p,['lineage','talent','potential','control','goal','known','created','session'])&&id(p.lineage)&&int(p.talent,1,3)&&int(p.potential,1,100)&&int(p.control,0,p.potential)&&n.goals.includes(p.goal));
  ok(Array.isArray(p.known)&&uniq(p.known)&&p.known.every(k=>{const t=lookup(r.catalog,k);return t&&t.power<=p.potential&&t.control<=p.control&&(t.lineage===null||t.lineage===p.lineage)}));
  ok(Array.isArray(p.created)&&p.created.length<=32&&uniq(p.created.map(t=>t.id))&&p.created.every(t=>{const pair=generatedOptions(r,p);return pair.some(x=>same(x,t))&&p.control>=r.requiredControl}));
  if(p.session!==null){
   const s=p.session,finish=w.events.find(e=>e.id===s.finish);
   ok(keys(s,['finish','location','mode','target'])&&finish&&!finish.done&&finish.due>=w.minute&&finish.routine?.kind==='researchFinish'&&finish.routine.npc===n.id&&finish.routine.location===s.location&&n.location===s.location&&!n.transit&&['practice','study','invent'].includes(s.mode)&&typeof s.target==='string');
   ok(s.mode==='practice'?s.target==='control':s.mode==='study'?!!lookup(r.catalog,s.target):generatedOptions(r,p).some(x=>x.id===s.target));
  }
 }
}
const same=(a,b)=>keys(b,['id','name','system','power','cost'])&&Object.keys(a).every(k=>a[k]===b[k]);
function generatedOptions(r,p){
 const out=[];for(let i=0;i<p.known.length;i++)for(let j=i+1;j<p.known.length;j++){
  const t=composeTechnique(lookup(r.catalog,p.known[i]),lookup(r.catalog,p.known[j]),r.system,Math.min(r.maxPower,p.potential));if(t)out.push(t);
 }
 return out.sort((a,b)=>a.id.localeCompare(b.id));
}
function adopt(w,n,t){
 const c=w.combat;if(c?.opponentId===n.id&&c.status!=='active'&&t.system===c.rules.energySystem&&t.power<=c.rules.maxEnergyPower){
  const old=c.opponent.ability;
  if(!old||t.power>old.power)c.opponent.ability={system:t.system,power:t.power,cost:t.cost};
 }
}
function choose(r,n){
 const p=n.research;
 if(!p||!r.system||!n.psychology||n.psychology.activeGoal!==p.goal||n.psychology.fatigue>=700)return null;
 const available=r.catalog.filter(t=>!p.known.includes(t.id)&&t.power<=p.potential&&t.control<=p.control&&(t.lineage===null||t.lineage===p.lineage)).sort((a,b)=>a.id.localeCompare(b.id));
 if(available.length)return {mode:'study',target:available[0].id};
 const invent=generatedOptions(r,p).find(x=>!p.created.some(t=>t.id===x.id));
 if(invent&&p.created.length<32&&p.control>=Math.ceil(r.requiredControl/2)&&(p.control>=r.requiredControl||p.control<p.potential))return {mode:'invent',target:invent.id};
 return p.control<p.potential?{mode:'practice',target:'control'}:null;
}
export function cancelResearch(n){if(n.research?.session)n.research.session=null}
export function applyResearchRoutine(w,e,{playerStationary}){
 const r=w.research,n=w.npcs.find(n=>n.id===e.routine.npc),p=n.research,slot=e.routine;
 const skip=()=>{e.routineOutcome='skipped';return null};
 const finish=(text,significant=false)=>{e.routineOutcome='applied';return {text,visibility:playerStationary&&w.location===n.location?'player':'hidden',witnesses:[n.id],significant}};
 if(!p||!r||n.transit||n.location!==slot.location||w.combat?.status==='active'&&w.combat.opponentId===n.id){if(p?.session?.finish===e.id)cancelResearch(n);return skip();}
 if(slot.kind==='researchStart'){
  if(p.session)return skip();
  const plan=choose(r,n);if(!plan)return skip();
  const next=w.events.find(x=>x.id==='routine-'+Math.floor(e.due/1440)+'-'+slot.finish);
  ok(next&&!next.done);
  p.session={...plan,finish:next.id,location:slot.location};
  return finish((n.name||'NPC')+' приступает к занятию.');
 }
 if(p.session?.finish!==e.id)return skip();
 const s=p.session;p.session=null;
 // Fatigue and shifting priorities may cancel a session even at its scheduled end.
 if(n.psychology.fatigue>=900)return finish((n.name||'NPC')+' прекращает занятие без результата.');
 activityExperience(n,p.goal);
 n.psychology.fatigue=Math.min(1000,n.psychology.fatigue+r.effort);refreshGoal(n);
 if(s.mode==='practice'){p.control=Math.min(p.potential,p.control+p.talent);return finish((n.name||'NPC')+' завершает тренировку.');}
 if(s.mode==='study'){
  const t=lookup(r.catalog,s.target);
  ok(t&&!p.known.includes(t.id));p.known.push(t.id);adopt(w,n,t);return finish((n.name||'NPC')+' осваивает технику: '+t.name+'.',true);
 }
 const t=generatedOptions(r,p).find(t=>t.id===s.target);
 ok(t&&!p.created.some(x=>x.id===t.id));
 if(p.control<r.requiredControl){p.control=Math.min(p.potential,p.control+p.talent);return finish((n.name||'NPC')+' завершает опыт без новой техники.');}
 p.created.push(t);adopt(w,n,t);return finish((n.name||'NPC')+' создаёт технику: '+t.name+'.',true);
}
