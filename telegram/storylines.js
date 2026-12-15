// Bounded authored opportunities, not a universal story generator.
// World state and the explicit clock are the only inputs.
import {weatherAt,knownLocation} from './geography.js';
import {relationshipExperience} from './psychology.js';
const ok=v=>{if(!v)throw Error('Invalid storyline state or action')};
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const name=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=100&&!/[\r\n]/.test(v);
const keys=(v,a)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===a.length&&a.every(k=>Object.hasOwn(v,k));
const unique=a=>new Set(a).size===a.length;
const find=(a,k)=>a.find(x=>x.id===k);
const phases=['dormant','open','accepted','completed','declined','abandoned','npc','missed','skipped'];
const outcomes=['completed','npc','missed','skipped'];
const labels={open:'Доступно',accepted:'Принято',completed:'Выполнено',declined:'Отклонено',abandoned:'Оставлено',npc:'Решено без участия игрока',missed:'Возможность упущена'};
const npc=(w,l)=>find(w.npcs,l.npc);
const present=(w,l)=>npc(w,l)?.location===l.location&&!npc(w,l)?.transit&&!(w.combat?.status==='active'&&w.combat.opponentId===l.npc);
const eventId=(l,stage)=>'story-'+l.id+'-'+stage;
const date=(l,stage)=>stage==='open'?l.at:stage==='close'?l.until:l.after;
const progress=(w,l)=>find(w.storylines.progress,l.id);
const stages=['open','close','effect'];
function roll(seed,k){let h=seed>>>0;for(const c of k)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;return h%100;}
function gateValid(w,l,g){
 if(!g||typeof g!=='object')return false;
 if(g.kind==='stock')return keys(g,['kind','node','below'])&&w.economy?.nodes.some(n=>n.id===g.node)&&int(g.below,1,10001);
 if(g.kind==='weather')return keys(g,['kind','value'])&&!!w.geography&&['clear','rain','storm','snow','fog'].includes(g.value);
 if(g.kind==='pact')return keys(g,['kind','a','b','value'])&&w.politics?.relations.some(r=>r.a===g.a&&r.b===g.b)&&['none','trade','alliance'].includes(g.value);
 if(g.kind==='trust')return keys(g,['kind','min'])&&int(g.min,-100,100);
 if(g.kind==='previous'){const p=find(w.storylines.lines,g.line);return keys(g,['kind','line','value'])&&p&&p.after<l.at&&outcomes.includes(g.value);}
 return false;
}
function gate(w,l,g){
 if(g.kind==='stock')return find(w.economy.nodes,g.node).remaining<g.below;
 if(g.kind==='weather')return weatherAt(w,l.location)?.kind===g.value;
 if(g.kind==='pact')return w.politics.relations.find(r=>r.a===g.a&&r.b===g.b).pact===g.value;
 if(g.kind==='trust')return (npc(w,l).relations.trust??0)>=g.min;
 if(g.kind==='previous')return find(w.storylines.progress,g.line).outcome===g.value;
 return false;
}
export function validateStorylines(w){
 const s=w.storylines;
 if(s===undefined){ok(w.events.every(e=>!e.id.startsWith('story-')&&e.storyline===undefined));return;}
 const place=k=>w.locations.some(l=>l.id===k);
 ok(keys(s,['seed','timeline','lines','progress'])&&int(s.seed,0,4294967295)&&['canonical','alternate'].includes(s.timeline)&&Array.isArray(s.lines)&&s.lines.length<=60&&Array.isArray(s.progress)&&s.progress.length===s.lines.length&&unique(s.lines.map(l=>l.id))&&unique(s.progress.map(p=>p.id)));
 for(const l of s.lines){
  ok(keys(l,['id','title','location','npc','goal','public','timeline','at','until','after','chance','gates','task','trustReward'])&&id(l.id)&&name(l.title)&&place(l.location)&&npc(w,l)&&id(l.goal)&&npc(w,l).goals.includes(l.goal)&&typeof l.public==='boolean'&&['both','canonical','alternate'].includes(l.timeline)&&int(l.at,0,9999998)&&int(l.until,l.at+1,9999999)&&int(l.after,l.until+1,10000000)&&int(l.chance,0,100)&&Array.isArray(l.gates)&&l.gates.length<=8&&l.gates.every(g=>gateValid(w,l,g))&&int(l.trustReward,0,20));
  const t=l.task;
  ok(keys(t,['kind','location','job'])&&place(t.location)&&['observe','visit','work'].includes(t.kind)&&(t.kind==='work'?w.economy?.jobs.some(j=>j.id===t.job&&j.location===t.location):t.job===null));
  const p=progress(w,l);
  ok(keys(p,['id','phase','known','outcome'])&&phases.includes(p.phase)&&(p.known===null||Object.hasOwn(labels,p.known))&&(p.outcome===null||outcomes.includes(p.outcome))&&(l.public||p.known===null));
  const done=stage=>w.events.some(e=>e.id===eventId(l,stage)&&e.done);
  ok((p.phase==='dormant')===!done('open')&&(p.outcome!==null)===done('effect'));
  if(done('close'))ok(['completed','npc','missed','skipped'].includes(p.phase));
  if(p.outcome!==null)ok(p.outcome===p.phase);
  if(p.known!==null)ok(!['dormant','skipped'].includes(p.phase));
  if(p.phase==='accepted'||p.phase==='declined'||p.phase==='abandoned')ok(l.public&&p.known===p.phase);
  if(p.phase==='completed')ok(l.public&&p.known==='completed');
  for(const stage of stages)if(date(l,stage)<w.minute)ok(done(stage));
 }
 for(const e of w.events.filter(e=>e.storyline!==undefined||e.id.startsWith('story-'))){
  const x=e.storyline,l=x&&find(s.lines,x.id);
  ok(keys(x,['id','stage'])&&l&&stages.includes(x.stage)&&e.id===eventId(l,x.stage)&&e.due===date(l,x.stage)&&e.kind==='world'&&e.visibility==='hidden'&&e.text==='Story opportunity'&&e.witnesses.length===0&&(!e.done||e.due<=w.minute)&&!e.nature&&!e.routine&&!e.political&&!e.effect);
 }
}
export function materializeStorylines(w,end){
 if(!w.storylines)return;
 for(const l of w.storylines.lines)for(const stage of stages){
  const due=date(l,stage),id=eventId(l,stage);
  if(due<w.minute||due>end||w.events.some(e=>e.id===id))continue;
  ok(w.events.length<2048);w.events.push({id,due,kind:'world',text:'Story opportunity',visibility:'hidden',done:false,witnesses:[],storyline:{id:l.id,stage}});
 }
}
export function applyStoryline(w,e,{playerStationary}){
 const l=find(w.storylines.lines,e.storyline.id),p=progress(w,l),n=npc(w,l);
 const local=l.public&&playerStationary&&w.location===l.location&&present(w,l);
 const result=(text,visible=local,knows=present(w,l))=>({text,visibility:visible?'player':'hidden',witnesses:knows?[n.id]:[]});
 if(e.storyline.stage==='open'){
  if((l.timeline!=='both'&&l.timeline!==w.storylines.timeline)||roll(w.storylines.seed,l.id)>=l.chance||!l.gates.every(g=>gate(w,l,g))){p.phase='skipped';return null;}
  p.phase='open';if(local)p.known='open';
  return result('Возникла возможность: '+l.title+'.');
 }
 if(e.storyline.stage==='close'){
  if(['skipped','completed'].includes(p.phase))return null;
  // NPCs pursue their own goal; an unaccepted or failed opportunity need not wait.
  const active=present(w,l)&&(!n.psychology||n.psychology.activeGoal===l.goal);
  p.phase=active?'npc':'missed';if(local)p.known=p.phase;
  if(active){n.goalProgress??={};Object.defineProperty(n.goalProgress,l.goal,{value:Math.min(100,(Object.hasOwn(n.goalProgress,l.goal)?n.goalProgress[l.goal]:0)+1),enumerable:true,writable:true,configurable:true});}
  return result((active?'NPC решил вопрос самостоятельно: ':'Возможность завершилась без результата: ')+l.title+'.',local,active||present(w,l));
 }
 p.outcome=p.phase;
 if(p.phase==='skipped')return null;
 // Persistent relational consequence only after a verified completed task.
 if(p.phase==='completed'){
  const prev=n.relations.trust??0;n.relations.trust=Math.min(100,prev+l.trustReward);relationshipExperience(n,'trust',n.relations.trust-prev);
  return result('Последствие выполненного задания: '+l.title+(n.relations.trust>prev?'. Доверие укрепилось.':'.'),local);
 }
 return result('Завершилась сюжетная линия: '+l.title+'.');
}
export function storylinePlan(w,input){
 const l=w.storylines&&find(w.storylines.lines,input.id),p=l&&progress(w,l);
 ok(l?.public&&p.known!==null&&w.minute<l.until);
 if(input.mode==='abandon')ok(p.phase==='accepted');
 else ok(['accept','decline'].includes(input.mode)&&p.phase==='open'&&w.location===l.location&&present(w,l));
 return {id:l.id,mode:input.mode,minutes:1};
}
export function completeStoryline(w,plan){
 let l;try{storylinePlan(w,plan);l=find(w.storylines.lines,plan.id)}catch{return null}
 const p=progress(w,l);p.phase=plan.mode==='accept'?'accepted':plan.mode==='decline'?'declined':'abandoned';p.known=p.phase;
 return {id:l.id,text:labels[p.phase]+': '+l.title+'.',witnesses:present(w,l)&&w.location===l.location?[l.npc]:[]};
}
// Called only after successful coordinator actions, never on requested intent.
export function fulfillStorylines(w,evidence){
 if(!w.storylines||!evidence)return [];
 const matches=w.storylines.lines.filter(l=>{const p=progress(w,l),t=l.task;return p.phase==='accepted'&&w.minute<l.until&&t.kind===evidence.kind&&t.location===evidence.location&&(t.kind!=='work'||t.job===evidence.job)});
 return matches.map(l=>{const p=progress(w,l);p.phase='completed';p.known='completed';return {id:l.id,text:'Выполнено задание: '+l.title+'.',witnesses:present(w,l)&&w.location===l.location?[l.npc]:[]};});
}
export function discoverStorylines(w){
 if(!w.storylines)return [];
 const changes=[];
 for(const l of w.storylines.lines){
  const p=progress(w,l);
  if(!l.public||l.location!==w.location||!present(w,l)||!Object.hasOwn(labels,p.phase)||p.known===p.phase)continue;
  // Never disclose unencountered expired opportunities retroactively.
  if(p.known===null&&p.phase!=='open')continue;
  p.known=p.phase;changes.push({id:l.id,text:labels[p.phase]+': '+l.title+'.',witnesses:[l.npc]});
 }
 return changes;
}
export function storylinesPublic(w){
 return w.storylines.lines.filter(l=>progress(w,l).known!==null).map(l=>{
  const t=l.task,place=knownLocation(w,t.location)?find(w.locations,t.location).name:'Неизвестное место';
  const action={observe:'Осмотреть местность',visit:'Посетить место',work:'Выполнить работу'}[t.kind];
  return {id:l.id,title:l.title,status:labels[progress(w,l).known],deadline:l.until,objective:action+' · '+place+(t.kind==='work'&&knownLocation(w,t.location)?' · '+find(w.economy.jobs,t.job).name:'')};
 });
}
export function parseStoryline(w,t){
 const m=/^(принимаю задание|отклоняю задание|оставляю задание) (.+)$/.exec(t);if(!m)return null;
 const bad={kind:'clarify',reason:'Уточни доступное известное задание.'};
 if(!w.storylines)return bad;
 const mode={'принимаю задание':'accept','отклоняю задание':'decline','оставляю задание':'abandon'}[m[1]];
 const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е');
 const matches=storylinesPublic(w).filter(l=>norm(l.title)===m[2]);
 if(matches.length!==1)return bad;
 const input={kind:'storyline',mode,id:matches[0].id};
 try{storylinePlan(w,input);return input}catch{return bad}
}
