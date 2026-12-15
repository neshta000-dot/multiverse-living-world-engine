// Synthetic-only dialogue commitments. Canonical records are append-only;
// private obligation metadata points to records and survives snapshots.
import {npcContext} from './memory.js';
import {emotionalReply} from './emotional-memory.js';
import {personalityIntent,personalityResponse} from './personality.js';
import {bondIntent,bondResponse} from './player-bonds.js';
export const conversationEnabled=s=>s?.story_id==='synthetic-server-save'&&s?.consentAt==='synthetic'&&s?.confirmed===true&&s?.storyStatus==='active';
const prefix='mlw-dialogue:';
export function conversationIntent(words){
 const x=String(words).trim().toLowerCase().replace(/ё/g,'е').replace(/[.!?]+$/u,'').trim();
 const personal=personalityIntent(x);if(personal)return {kind:personal};
 const bond=bondIntent(x);if(bond)return {kind:bond};
 const offer=/^(?:предлагаю встретиться|давай встретимся) здесь через (\d{1,4}|пять|десять|пятнадцать|тридцать) минут(?:у|ы)?$/u.exec(x);
 if(offer){
  const minutes=Number(({пять:5,десять:10,пятнадцать:15,тридцать:30})[offer[1]]??offer[1]);
  return {kind:'meeting_offer',minutes:minutes>=1&&minutes<=1440?minutes:null};
 }
 if(x==='я пришел на встречу'||x==='я пришла на встречу')return {kind:'meeting_arrival'};
 if(x==='отменяю встречу')return {kind:'meeting_cancel'};
 if(x==='обещаю поговорить позже'||x==='обещаю продолжить разговор позже')return {kind:'promise'};
 if(x==='продолжим разговор'||x==='давай продолжим разговор')return {kind:'continue'};
 if(x==='а подробнее'||x==='что ты имеешь в виду'||x==='о чем мы говорили')return {kind:'followup'};
 if(x==='не буду выполнять обещание'||x==='нарушаю обещание'||x==='отказываюсь от обещания')return {kind:'break_promise'};
 if(x==='прости за нарушенное обещание'||x==='извиняюсь за нарушенное обещание')return {kind:'apology'};
 if(x==='давай помиримся'||x==='можем помириться')return {kind:'reconcile'};
 if(x==='ты мне доверяешь'||x==='как ты ко мне относишься')return {kind:'trust'};
 if(x==='о чем мы договорились'||x==='что я обещал'||x==='что я обещала')return {kind:'recall'};
 return null;
}
export function openCommitments(memory,npc){
 const known=npcContext(memory,npc.id);
 return (memory.npc_memory[npc.id]?.obligations??[]).flatMap(raw=>{
  if(!raw.startsWith(prefix))return [];
  try{
   const a=JSON.parse(raw.slice(prefix.length));
   if(!a||!['meeting','promise'].includes(a.kind)||!Number.isSafeInteger(a.created)||!Number.isSafeInteger(a.due)||typeof a.location!=='string'||!known.some(r=>r.id===a.id&&r.kind==='agreement'&&r.visibility==='player'))return [];
   return [a];
  }catch{return []}
 });
}
export function replaceCommitments(memory,npc,items){
 return [...(memory.npc_memory[npc.id]?.obligations??[]).filter(x=>!x.startsWith(prefix)),...items.map(a=>prefix+JSON.stringify(a))];
}
const name=n=>typeof n.name==='string'&&n.name.trim()?n.name:'Собеседник';
export function conversationResponse(memory,w,npc,choice,preferred,words,seq,formatTime){
 const intent=conversationIntent(words);
 if(!intent)return null;
 const bond=bondResponse(memory,w,npc,intent.kind,choice,seq);
 if(bond)return bond;
 if(choice!=='respond')return null;
 const personal=personalityResponse(npc,intent.kind,memory);if(personal)return personal;
 const items=openCommitments(memory,npc),meeting=items.find(a=>a.kind==='meeting'),promise=items.find(a=>a.kind==='promise');
 const id='turn-'+seq+'-agreement',reply='turn-'+seq+'-reply';
 const result=(line,record=null,updated=items,outcome=null,emotionRefs=[])=>({line:'— '+line,record,items:updated,outcome,emotionRefs});
 const event=(text,refs=[])=>({id,text,refs:[reply,...refs]});
 const add=(kind,due)=>({id,kind,created:w.minute,due,location:w.location});
 switch(intent.kind){
  case 'meeting_offer':{
   if(!intent.minutes)return result('Уточни время встречи.');
   if(meeting&&w.minute<=meeting.due+5)return result('У нас уже есть назначенная встреча: '+formatTime(meeting.due)+'.');
   if(meeting)return result('Срок прежней встречи уже прошёл. Давай сначала уточним её.');
   if(preferred!=='respond')return result('Не могу обещать, что буду свободен.');
   const a=add('meeting',w.minute+intent.minutes);
   return result('Договорились. Встретимся здесь: '+formatTime(a.due)+'.',event(name(npc)+': согласована встреча — '+formatTime(a.due)+'.'),[...items,a]);
  }
  case 'meeting_arrival':
   if(!meeting)return result('У нас нет действующей договорённости о встрече.');
   if(w.minute>meeting.due+5)return result('Срок нашей встречи уже прошёл.');
   if(w.location!==meeting.location)return result('Мы договаривались встретиться в другом месте.');
   if(w.minute<meeting.due)return result('Ты рано. Мы договорились на '+formatTime(meeting.due)+'.');
   return result('Хорошо, мы встретились. О чём поговорим?',event('Встреча с '+name(npc)+' состоялась.',[meeting.id]),items.filter(a=>a!==meeting),'fulfilled');
  case 'meeting_cancel':
   if(!meeting||w.minute>meeting.due+5)return result('Действующей встречи уже нет.');
   return result('Понял. Тогда отменяем встречу.',event(name(npc)+': встреча отменена по обращению игрока.',[meeting.id]),items.filter(a=>a!==meeting));
  case 'promise':{
   if(promise)return result('Помню. У нас уже есть твоё обещание продолжить разговор.');
   const a=add('promise',0);
   return result('Хорошо. Буду помнить об этом.',event(name(npc)+': услышано обещание игрока продолжить разговор позже.'),[...items,a]);
  }
  case 'continue':
   if(promise&&w.minute>promise.created)return result('Слово сдержано. Продолжим.',event(name(npc)+': обещание продолжить разговор выполнено.',[promise.id]),items.filter(a=>a!==promise),'fulfilled');
   if(npcContext(memory,npc.id).some(r=>r.kind==='dialogue'&&r.id.endsWith('-reply')&&r.text.includes('слушает обращение.')))return result('Помню наш предыдущий разговор. Что хочешь уточнить?');
   return result('Давай поговорим. С чего начнём?');
  case 'break_promise':
   if(!promise)return result('Сейчас у нас нет такого обещания.');
   return result('Жаль. Теперь на твоё обещание нельзя рассчитывать.',event(name(npc)+': игрок явно отказался от данного обещания.',[promise.id]),items.filter(a=>a!==promise),'broken');
  case 'apology':
  case 'reconcile':
  case 'trust':{
   const r=emotionalReply(memory,npc,intent.kind);
   return result(r.line,null,items,r.outcome??null,r.refs??[]);
  }
  case 'followup':{
   const prior=npcContext(memory,npc.id).filter(r=>r.kind==='dialogue'&&r.id.endsWith('-reply')&&r.text.includes('слушает обращение.')).sort((a,b)=>Number(b.id.split('-')[1])-Number(a.id.split('-')[1]))[0];
   if(!prior)return result('Уточни, о чём хочешь поговорить.');
   return result(npc.temperament==='reserved'?'Помню разговор. Что уточнить?':npc.temperament==='outgoing'?'Да, помню нашу беседу. Давай уточним, что именно тебя интересует.':'Вернёмся к предыдущей беседе. Какой момент уточнить?');
  }
  case 'recall':{
   const lines=[];
   if(meeting&&w.minute<=meeting.due+5)lines.push('Встреча назначена на '+formatTime(meeting.due)+'.');
   if(promise)lines.push('Есть твоё обещание продолжить разговор позже.');
   return result(lines.join(' ')||'Открытых договорённостей между нами нет.');
  }
 }
}
export function commitmentEvents(memory,w,npc,items,formatTime,{initiative=false}={}){
 const out=[],updated=items.filter(a=>{
  if(a.kind!=='meeting'||w.minute<=a.due+5)return true;
  out.push({text:'Срок встречи с '+name(npc)+' истёк; встреча не подтверждена.',refs:[a.id],kind:'agreement'});
  return false;
 });
 if(initiative&&!w.pending&&!npc.transit&&npc.location===w.location){
  const known=npcContext(memory,npc.id);
  const a=updated.find(a=>a.kind==='meeting'&&a.location===w.location&&w.minute>=a.due&&w.minute<=a.due+5&&!known.some(r=>r.kind==='initiative'&&r.refs.includes(a.id)));
  if(a)out.push({text:name(npc)+' обращается к тебе:\n— Мы договаривались встретиться. Сейчас удобно поговорить?',refs:[a.id],kind:'initiative'});
 }
 return {items:updated,events:out};
}
