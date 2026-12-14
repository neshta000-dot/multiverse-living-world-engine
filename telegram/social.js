// Synthetic, directional NPC-to-NPC relations. No player consent is inferred.
import {relationshipExperience,meetingExperience} from './psychology.js';
const ensure=ok=>{if(!ok)throw Error('Invalid NPC social state')};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const keys=(x,list)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===list.length&&list.every(k=>Object.hasOwn(x,k));
const clamp=(x,a=0,b=100)=>Math.max(a,Math.min(b,x));
const kinds=new Set(['cooperate','conflict','betray','apologize','reconcile','rivalry','romance_offer','romance_end','reopen']);
const pair=(n,other)=>n.social?.ties?.[other.id];
const relation=(n,other)=>n.connections?.[other.id]||{};
const canRomance=(n,other)=>n.social.age>=18&&other.social.age>=18&&n.social.preferences.includes(other.id);
const newTie=()=>({attraction:0,grievance:0,apology:false,boundary:'open',partnered:false});
export function newSocial(age,preferences=[]){return {age,preferences:[...preferences],joy:0,hurt:0,ties:{}};}
export function validateSocial(w){
 const byId=new Map(w.npcs.map(n=>[n.id,n]));
 for(const n of w.npcs){
  if(n.social===undefined)continue;
  const p=n.social;
  ensure(keys(p,['age','preferences','joy','hurt','ties'])&&int(p.age,0,100000)&&int(p.joy,0,1000)&&int(p.hurt,0,1000));
  ensure(Array.isArray(p.preferences)&&new Set(p.preferences).size===p.preferences.length&&p.preferences.every(id=>id!==n.id&&byId.has(id)&&byId.get(id).social&&p.age>=18&&byId.get(id).social.age>=18));
  ensure(p.ties&&typeof p.ties==='object'&&!Array.isArray(p.ties)&&Object.keys(p.ties).length<=w.npcs.length-1);
  for(const [id,t] of Object.entries(p.ties)){
   const other=byId.get(id);
   ensure(other&&other!==n&&other.social&&keys(t,['attraction','grievance','apology','boundary','partnered'])&&int(t.attraction,0,100)&&int(t.grievance,0,100)&&typeof t.apology==='boolean'&&['open','closed'].includes(t.boundary)&&typeof t.partnered==='boolean');
   ensure(t.attraction===0||canRomance(n,other));
   ensure(!t.apology||t.grievance>0);
   ensure(!t.partnered||(canRomance(n,other)&&canRomance(other,n)&&t.boundary==='open'&&pair(other,n)?.partnered===true));
  }
 }
}
export function validSocialMeeting(n,other,r){
 return n?.social&&other?.social&&kinds.has(r.socialKind)&&r.axis===undefined&&r.delta===undefined&&
  (!['romance_offer','romance_end','reopen'].includes(r.socialKind)||n.social.age>=18&&other.social.age>=18);
}
export function advanceSocial(w,to){
 const dt=to-w.minute;ensure(int(dt,0,10000000));
 for(const n of w.npcs){if(!n.social)continue;n.social.joy=clamp(n.social.joy-dt,0,1000);n.social.hurt=clamp(n.social.hurt-dt,0,1000);}
}
function update(n,other,changes){
 n.connections??={};n.connections[other.id]??={};const r=n.connections[other.id];
 for(const [axis,delta] of Object.entries(changes)){
  const previous=r[axis]??0;r[axis]=clamp(previous+delta,-100,100);
  relationshipExperience(n,axis,r[axis]-previous);
 }
}
function emotion(n,joy,hurt){n.social.joy=clamp(n.social.joy+joy,0,1000);n.social.hurt=clamp(n.social.hurt+hurt,0,1000);}
// Directional friendship is inferred from independently accumulated trust,
// sympathy and closeness, not an automatically mutual relationship label.
export function bondKind(n,other){
 const t=pair(n,other),r=relation(n,other);
 if(t?.grievance)return 'strained';
 if(t?.partnered)return 'partner';
 if((r.trust??0)>=40&&(r.sympathy??0)>=30&&(r.closeness??0)>=12)return 'friend';
 return 'acquaintance';
}
function desire(n,other,t){
 const r=relation(n,other);
 return canRomance(n,other)&&t.boundary==='open'&&t.grievance===0&&t.attraction>=30&&
  (r.trust??0)>=25&&(r.sympathy??0)>=20&&(n.psychology?.stress??0)<700&&n.social.hurt<500;
}
function gainAttraction(n,other,t,amount){
 if(canRomance(n,other)&&t.boundary==='open')t.attraction=clamp(t.attraction+amount);
}
// Called only after actual co-location and authored opportunity checks. A skipped
// proposal never emits a scene or changes a tie. Private scores never become text.
export function socialEncounter(n,other,kind){
 const a=pair(n,other)||newTie(),b=pair(other,n)||newTie();
 const names=[n.name||'NPC',other.name||'NPC'],[x,y]=names;
 let text,significant=false,pleasant=false;
 if(kind==='romance_offer'){
  if(a.partnered||b.partnered||a.boundary==='closed'||b.boundary==='closed'||!desire(n,other,a))return null;
  if(desire(other,n,b)){
   a.partnered=b.partnered=true;pleasant=true;update(n,other,{attachment:5,closeness:5});update(other,n,{attachment:5,closeness:5});
   emotion(n,100,0);emotion(other,100,0);text=x+' предлагает начать романтические отношения. '+y+' соглашается.';significant=true;
  }else{
   b.boundary='closed';emotion(n,0,40);text=x+' предлагает начать романтические отношения. '+y+' отказывается.';significant=true;
  }
 }else if(kind==='romance_end'){
  if(!a.partnered||!b.partnered)return null;
  a.partnered=b.partnered=false;a.boundary=b.boundary='closed';emotion(other,0,120);text=x+' сообщает '+y+' о прекращении романтических отношений.';significant=true;
 }else if(kind==='reopen'){
  if(a.boundary!=='closed'||!canRomance(n,other)||a.grievance||a.attraction<30||(relation(n,other).trust??0)<40||n.social.hurt>=500)return null;
  a.boundary='open';text=x+' сообщает, что готов обсуждать романтические отношения с '+y+'.';
 }else if(kind==='cooperate'){
  pleasant=true;
  const loyalty=bondKind(n,other)==='friend'?2:0;
  update(n,other,{trust:3,respect:2,sympathy:3,closeness:2,loyalty});
  update(other,n,{trust:8,respect:5,sympathy:5,closeness:3,loyalty:2});
  gainAttraction(n,other,a,4);gainAttraction(other,n,b,6);
  // Trust can recover, but cooperation is not forgiveness. An outstanding grievance
  // cannot vanish until a separate reconciliation opportunity is accepted.
  if(a.grievance>0)a.grievance=Math.max(1,a.grievance-4);
  if(b.grievance>0)b.grievance=Math.max(1,b.grievance-4);
  emotion(n,45,-10);emotion(other,60,-15);text=x+' помогает '+y+'.';
 }else if(kind==='conflict'||kind==='betray'){
  const severe=kind==='betray';
  update(other,n,{trust:severe?-25:-8,respect:severe?-15:-4,suspicion:severe?20:5,dislike:severe?15:4,loyalty:severe?-20:0});
  update(n,other,{trust:severe?0:-3,suspicion:severe?0:3});
  b.grievance=clamp(b.grievance+(severe?40:12));b.apology=false;b.attraction=clamp(b.attraction-(severe?20:5));
  if(!severe){a.grievance=clamp(a.grievance+6);a.apology=false;}
  emotion(other,0,severe?250:80);emotion(n,0,severe?0:40);
  text=severe?x+' нарушает договорённость с '+y+'.':x+' и '+y+' ссорятся.';significant=severe;
 }else if(kind==='apologize'){
  if(!b.grievance||b.apology)return null;
  b.apology=true;text=x+' приносит извинения '+y+'.';
 }else if(kind==='reconcile'){
  // Only the injured participant can take the initiative to forgive.
  if(!a.apology||a.grievance>16||n.social.hurt>=200||(relation(n,other).trust??0)<15)return null;
  a.grievance=0;a.apology=false;pleasant=true;update(n,other,{trust:3,dislike:-4,suspicion:-5});emotion(n,40,-40);
  text=x+' принимает извинения '+y+'.';significant=true;
 }else if(kind==='rivalry'){
  update(n,other,{jealousy:5,respect:2});emotion(n,0,30);
  text=x+' и '+y+' соперничают.';
 }else return null;
 n.social.ties[other.id]=a;other.social.ties[n.id]=b;
 if(pleasant){meetingExperience(n);meetingExperience(other);}
 return {text,significant};
}
