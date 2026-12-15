import {routineTravelAllowed} from './geography.js';
import {canEnter} from './politics.js';
import {economyDuration,applyEconomyRoutine,cancelEconomy} from './economy.js';
import {applyResearchRoutine,cancelResearch} from './research.js';
import {validSocialMeeting,socialEncounter} from './social.js';
import {activityChoice,activityExperience,relationshipExperience,meetingExperience} from './psychology.js';
// Deterministic daily NPC schedule. Time advances only with an explicit simulated turn.
const safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const minute=v=>Number.isSafeInteger(v)&&v>=0&&v<1440;
const axes=['trust','respect','sympathy','attachment','jealousy','fear','suspicion','dislike','closeness','loyalty'];
const invariant=(ok)=>{if(!ok)throw Error('Invalid living-world routine')};
const occurrence=(day,id)=>'routine-'+day+'-'+id;
export function validateRoutines(w){
 if(w.routines===undefined){
  invariant(w.npcs.every(n=>n.transit===undefined||n.transit===null));
  invariant(w.events.every(e=>e.routine===undefined));
  return;
 }
 const schedule=w.routines;
 invariant(Array.isArray(schedule)&&schedule.length<=48&&new Set(schedule.map(r=>r.id)).size===schedule.length);
 const npcs=new Map(w.npcs.map(n=>[n.id,n])),places=new Set(w.locations.map(l=>l.id)),byId=new Map(schedule.map(r=>[r.id,r]));
 for(const r of schedule){
  invariant(safeId(r.id)&&minute(r.at)&&npcs.has(r.npc)&&['depart','arrive','activity','meet','researchStart','researchFinish','economyStart','economyFinish'].includes(r.kind));
  if(r.kind==='depart'){
   const a=byId.get(r.arrival);
   const route=w.routes.find(x=>x.from===r.from&&x.to===r.to);
   invariant(!!route&&r.from!==r.to&&a?.kind==='arrive'&&a.npc===r.npc&&a.departure===r.id&&a.at===r.at+route.minutes);
  }
  if(r.kind==='arrive'){
   const d=byId.get(r.departure);
   invariant(d?.kind==='depart'&&d.arrival===r.id&&r.requires===undefined);
  }
  if(r.kind==='activity'){
   const n=npcs.get(r.npc),valid=c=>c&&typeof c.activity==='string'&&c.activity.trim().length>0&&c.activity.length<=100&&n.goals.includes(c.goal);
   invariant(places.has(r.location)&&valid(r));
   if(r.alternatives!==undefined)invariant(n.psychology&&Array.isArray(r.alternatives)&&r.alternatives.length<=8&&r.alternatives.every(c=>valid(c)&&Object.keys(c).length===2)&&new Set([r.goal,...r.alternatives.map(c=>c.goal)]).size===r.alternatives.length+1&&[r,...r.alternatives].every(c=>n.psychology.goals.some(g=>g.id===c.goal)));
   if(n.psychology)invariant(n.psychology.goals.some(g=>g.id===r.goal));
  }
  if(r.kind==='meet'){
   invariant(places.has(r.location)&&npcs.has(r.other)&&r.npc!==r.other);
   invariant(r.socialKind===undefined?axes.includes(r.axis)&&Number.isInteger(r.delta)&&Math.abs(r.delta)<=10:validSocialMeeting(npcs.get(r.npc),npcs.get(r.other),r));
  }
  if(r.kind==='researchStart'||r.kind==='researchFinish'){
   const n=npcs.get(r.npc);invariant(!!w.research&&!!n.research&&!!n.psychology&&w.research.labs.includes(r.location)&&r.requires===undefined);
   const other=byId.get(r.kind==='researchStart'?r.finish:r.start);
   invariant(!!other&&other.npc===r.npc&&other.location===r.location&&(r.kind==='researchStart'?other.kind==='researchFinish'&&other.start===r.id&&other.at===r.at+w.research.minutes:other.kind==='researchStart'&&other.finish===r.id&&r.at===other.at+w.research.minutes));
  }
  if(r.kind==='economyStart'||r.kind==='economyFinish'){
   const n=npcs.get(r.npc),duration=economyDuration(w,r.input);
   invariant(!!w.economy&&w.economy.accounts.some(a=>a.owner===r.npc)&&places.has(r.location)&&n.goals.includes(r.goal)&&r.requires===undefined&&!!duration);
   const other=byId.get(r.kind==='economyStart'?r.finish:r.start);
   invariant(!!other&&other.npc===r.npc&&other.location===r.location&&other.goal===r.goal&&JSON.stringify(other.input)===JSON.stringify(r.input)&&(r.kind==='economyStart'?other.kind==='economyFinish'&&other.start===r.id&&other.at===r.at+duration:other.kind==='economyStart'&&other.finish===r.id&&r.at===other.at+duration));
  }
  if(r.requires!==undefined){
   const dep=byId.get(r.requires);invariant(!!dep&&dep.at<r.at);
  }
 }
 for(const n of w.npcs){
  if(n.transit!=null){
   const t=n.transit,e=w.events.find(e=>e.id===t.arrival);
   const a=byId.get(e?.routine?.id),d=byId.get(a?.departure);
   invariant(!!e&&!e.done&&e.due>=w.minute&&e.routine.kind==='arrive'&&a?.npc===n.id&&d?.from===n.location&&d?.to===t.to&&t.at===e.due);
  }
  if(n.goalProgress!==undefined)invariant(n.goalProgress&&typeof n.goalProgress==='object'&&!Array.isArray(n.goalProgress)&&Object.entries(n.goalProgress).every(([goal,p])=>n.goals.includes(goal)&&Number.isInteger(p)&&p>=0&&p<=100));
 }
 invariant(w.events.every(e=>!e.id.startsWith('routine-')||e.routine!==undefined));
 for(const e of w.events.filter(e=>e.routine!==undefined)){
  const r=byId.get(e.routine.id),day=Math.floor(e.due/1440);
  invariant(!!r&&e.kind==='npc'&&e.id===occurrence(day,r.id)&&e.due===day*1440+r.at&&e.visibility==='hidden'&&
   JSON.stringify(e.routine)===JSON.stringify(r)&&e.witnesses.length===0&&e.effect===undefined&&
   (e.done?['applied','skipped'].includes(e.routineOutcome):e.routineOutcome===undefined));
 }
}
export function materializeRoutines(w,end){
 if(!w.routines?.length)return;
 // Include an entire touched day so a departure can always reference its arrival.
 for(let day=Math.floor(w.minute/1440);day<=Math.floor(end/1440);day++){
  for(const r of w.routines){
   const id=occurrence(day,r.id),due=day*1440+r.at;
   if(due<w.minute||w.events.some(e=>e.id===id))continue;
   if(w.events.length>=2048)throw Error('Living-world event limit; checkpoint required');
   w.events.push({id,due,kind:'npc',text:'NPC routine',visibility:'hidden',done:false,witnesses:[],routine:structuredClone(r)});
  }
 }
}
export function applyRoutine(w,e,{playerStationary}){
 const r=e.routine,day=Math.floor(e.due/1440),npc=w.npcs.find(n=>n.id===r.npc);
 const place=id=>w.locations.find(l=>l.id===id).name;
 const name=n=>n.name||'NPC';
 const visibleAt=loc=>playerStationary&&w.location===loc?'player':'hidden';
 const skip=()=>{e.routineOutcome='skipped';return null};
 const finish=(text,location,witnesses)=>{e.routineOutcome='applied';return {text,visibility:visibleAt(location),witnesses}};
 if(r.requires&&w.events.find(x=>x.id===occurrence(day,r.requires))?.routineOutcome!=='applied')return skip();
 if(r.kind==='economyStart'||r.kind==='economyFinish')return applyEconomyRoutine(w,e,{playerStationary});
 if(r.kind==='researchStart'&&w.economy?.sessions.some(s=>s.actor===npc.id))return skip();
 if(r.kind==='researchStart'||r.kind==='researchFinish')return applyResearchRoutine(w,e,{playerStationary});
 if(r.kind==='depart'){
  if(npc.transit||npc.location!==r.from||!canEnter(w,r.from,r.to,npc.id)||!routineTravelAllowed(w,r.from,r.to,w.minute,w.minute))return skip();
  const arrival=w.events.find(x=>x.id===occurrence(day,r.arrival));
  invariant(!!arrival&&!arrival.done);
  cancelResearch(npc);cancelEconomy(w,npc.id);
  npc.transit={to:r.to,at:arrival.due,arrival:arrival.id};
  npc.activity=null;
  return finish(name(npc)+' отправляется в путь.',r.from,[npc.id]);
 }
 if(r.kind==='arrive'){
  if(npc.transit?.arrival!==e.id)return skip();
  if(!canEnter(w,npc.location,npc.transit.to,npc.id)||!routineTravelAllowed(w,npc.location,npc.transit.to,e.due-w.routes.find(x=>x.from===npc.location&&x.to===npc.transit.to).minutes,e.due)){npc.transit=null;npc.activity=null;return finish(name(npc)+(w.geography?' не смог завершить путь.':' не смог пересечь границу.'),npc.location,[npc.id]);}
  npc.location=npc.transit.to;npc.transit=null;npc.activity=null;
  return finish(name(npc)+' прибывает: '+place(npc.location)+'.',npc.location,[npc.id]);
 }
 if(npc.transit||npc.location!==r.location)return skip();
 if(r.kind==='activity'){
  const candidates=[r,...(r.alternatives||[])];
  // A tired artificial NPC may independently choose an already authored
  // rest goal instead of the routine; no additional world resources acquired.
  if(npc.personality&&npc.psychology?.fatigue>=600&&npc.psychology.goals.some(g=>g.id==='rest'&&g.mode==='rest')&&!candidates.some(c=>c.goal==='rest'))candidates.push({goal:'rest',activity:'делает перерыв и отдыхает'});
  const chosen=activityChoice(npc,candidates);if(!chosen)return skip();
  cancelResearch(npc);cancelEconomy(w,npc.id);
  npc.activity=chosen.activity;
  npc.goalProgress??={};
  const old=Object.hasOwn(npc.goalProgress,chosen.goal)?npc.goalProgress[chosen.goal]:0;
  Object.defineProperty(npc.goalProgress,chosen.goal,{value:Math.min(100,old+1),enumerable:true,writable:true,configurable:true});
  activityExperience(npc,chosen.goal);
  return {...finish(name(npc)+': '+chosen.activity+'.',npc.location,[npc.id]),activityGoal:chosen.goal};
 }
 const other=w.npcs.find(n=>n.id===r.other);
 if(other.transit||other.location!==npc.location)return skip();
 if(r.socialKind!==undefined){
  const result=socialEncounter(npc,other,r.socialKind);if(!result)return skip();
  cancelResearch(npc);cancelEconomy(w,npc.id);cancelResearch(other);cancelEconomy(w,other.id);
  return {...finish(result.text,npc.location,[npc.id,other.id]),significant:result.significant};
 }
 cancelResearch(npc);cancelEconomy(w,npc.id);cancelResearch(other);cancelEconomy(w,other.id);
 npc.connections??={};npc.connections[other.id]??={};
 const relation=npc.connections[other.id];
 const old=relation[r.axis]??0;relation[r.axis]=Math.max(-100,Math.min(100,old+r.delta));
 relationshipExperience(npc,r.axis,relation[r.axis]-old);meetingExperience(npc);meetingExperience(other);
 return finish(name(npc)+' и '+name(other)+' встретились.',npc.location,[npc.id,other.id]);
}
