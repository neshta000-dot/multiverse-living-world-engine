// Directional emotional memory of synthetic NPCs towards the player.
// Private, durable, causal records are never sent to the language model.
import {npcContext} from './memory.js';
import {relationshipExperience} from './psychology.js';
const clamp=(x,min=-100,max=100)=>Math.max(min,Math.min(max,x));
const day=r=>Number(/^День (\d+) /.exec(r.game_time||'')?.[1]??0);
const minuteDay=w=>Math.floor(w.minute/1440)+1;
export function emotionalHistory(memory,npc){
 const history=npcContext(memory,npc.id).flatMap(r=>{
  const match=/^turn-(\d+)-feeling-(fulfilled|broken|apology|reconciled|fulfilled_unrewarded)$/u.exec(r.id);
  return r.kind==='emotion'&&r.visibility==='hidden'&&match?[{id:r.id,turn:Number(match[1]),outcome:match[2],day:day(r)}]:[];
 }).sort((a,b)=>a.turn-b.turn);
 const lastBreak=history.filter(x=>x.outcome==='broken').at(-1);
 const reconciled=history.filter(x=>x.outcome==='reconciled').at(-1);
 const grievance=lastBreak&&(!reconciled||reconciled.turn<lastBreak.turn)?lastBreak:null;
 const apology=grievance?history.filter(x=>x.outcome==='apology'&&x.turn>grievance.turn).at(-1):null;
 const repairDays=new Set(apology?history.filter(x=>x.outcome==='fulfilled'&&x.turn>apology.turn).map(x=>x.day):[]);
 const positiveDays=new Set(history.filter(x=>x.outcome==='fulfilled').map(x=>x.day));
 return {history,grievance,apology,repairDays,positiveDays};
}
export function emotionalReply(memory,npc,intent){
 const h=emotionalHistory(memory,npc);
 if(intent==='apology'){
  if(!h.grievance)return {line:'Не вижу между нами неразрешённого нарушения обещания.'};
  if(h.apology)return {line:'Я уже услышал извинения. Теперь важны поступки.'};
  return {line:'Спасибо за извинения. Но доверие нужно восстановить поступками.',outcome:'apology',refs:[h.grievance.id]};
 }
 if(intent==='reconcile'){
  if(!h.grievance)return {line:'У нас нет такого неразрешённого конфликта.'};
  if(!h.apology||h.repairDays.size<2||(npc.relations.trust??0)<0)return {line:'Я пока не готов считать вопрос закрытым. Мне нужны поступки и время.'};
  return {line:'Я вижу, что ты стараешься. Давай оставим этот конфликт в прошлом.',outcome:'reconciled',refs:[h.grievance.id,h.apology.id]};
 }
 if(intent==='trust'){
  if(h.grievance)return {line:h.apology?'Я помню извинение, но доверие ещё восстанавливается.':'Я помню нарушенное обещание. Пока мне трудно положиться на твоё слово.'};
  const t=npc.relations.trust??0;
  return {line:t>=35?'На твоё слово уже можно положиться.':t>=10?'У меня есть причины доверять тебе.':t<0?'Пока я отношусь к твоим словам осторожно.':'Мы ещё недостаточно хорошо знакомы.'};
 }
 return null;
}
export function applyEmotionalOutcome(memory,w,npc,outcome,seq,refs){
 const h=emotionalHistory(memory,npc),today=minuteDay(w);
 const already= h.positiveDays.has(today);
 // One positive trust award per NPC per game day, even across separate
 // offers and repeated promises. A real fulfillment is still remembered.
 if(outcome==='fulfilled'&&already)outcome='fulfilled_unrewarded';
 let change={},joy=0,hurt=0;
 if(outcome==='fulfilled'){
  const trust=npc.temperament==='reserved'?3:5;
  change={trust,respect:2,closeness:1,suspicion:-2};joy=30;
  if(!h.grievance&&h.positiveDays.size>=2&&(npc.relations.trust??0)>=15)change.attachment=2;
 }else if(outcome==='broken'){
  change={trust:-12,respect:-4,suspicion:6,attachment:-2};hurt=80;
 }else if(outcome==='reconciled'){change={trust:3,suspicion:-3};joy=15;hurt=-20;}
 for(const [axis,delta] of Object.entries(change)){
  const previous=npc.relations[axis]??0;
  // Do not create negative attachment/suspicion simply by reducing zero.
  npc.relations[axis]=clamp(previous+delta,['attachment','suspicion','closeness'].includes(axis)?0:-100);
  relationshipExperience(npc,axis,npc.relations[axis]-previous);
 }
 if(npc.social){npc.social.joy=clamp(npc.social.joy+joy,0,1000);npc.social.hurt=clamp(npc.social.hurt+hurt,0,1000);}
 return {id:'turn-'+seq+'-feeling-'+outcome,text:({fulfilled:'Подтверждённый поступок укрепил доверие.',fulfilled_unrewarded:'Подтверждённый поступок запомнен без повторного бонуса.',broken:'Установлено явное нарушение обещания.',apology:'Извинение услышано; конфликт остаётся открытым.',reconciled:'Принято примирение после подтверждённых поступков.'})[outcome],refs};
}
