// Only the explicitly isolated sandbox uses this module. Its fictional test
// actor is defined as 25 years old, independently of any Telegram profile.
import {npcContext} from './memory.js';
import {emotionalHistory} from './emotional-memory.js';
export const TEST_ACTOR_AGE=25;
const intents=new Map([
 ['давай дружить','friend_offer'],['мы друзья','bond_status'],['как наши отношения','bond_status'],
 ['давай встречаться','romance_offer'],['давай начнем романтические отношения','romance_offer'],
 ['согласен на романтические отношения','romance_accept'],['согласна на романтические отношения','romance_accept'],
 ['не хочу романтических отношений','romance_decline'],['давай расстанемся','romance_decline'],
 ['не хочу дружить','friend_decline'],['готов обсуждать отношения','bond_reopen'],['готова обсуждать отношения','bond_reopen']
]);
export const bondIntent=x=>intents.get(x)??null;
const minutes=r=>{
 const m=/^День (\d+) (\d\d):(\d\d)$/u.exec(r.game_time??'');
 return m?(Number(m[1])-1)*1440+Number(m[2])*60+Number(m[3]):-1;
};
const bondKinds=new Set(intents.values());
const outcomes=new Set(['friend','proposal','partner','romance_closed','friend_closed','reopened','npc_ended']);
export function bondHistory(memory,npc){
 const history=npcContext(memory,npc.id).flatMap(r=>{
  const m=/^turn-(\d+)-bond-(\w+)$/u.exec(r.id);
  return r.kind==='bond'&&r.visibility==='hidden'&&m&&outcomes.has(m[2])?[{id:r.id,turn:Number(m[1]),kind:m[2],minute:minutes(r)}]:[];
 }).sort((a,b)=>a.turn-b.turn);
 let friend=null,partner=null,offer=null,closed=false,friendClosed=false,invited=false,npcClosed=false;
 for(const r of history){
  if(r.kind==='friend'){friend=r;friendClosed=false;}
  if(r.kind==='proposal'){offer=r;invited=true;}
  if(r.kind==='partner'){partner=r;offer=null;invited=true;}
  if(r.kind==='romance_closed'){partner=null;offer=null;closed=true;}
  if(r.kind==='friend_closed'){friend=null;partner=null;offer=null;closed=true;friendClosed=true;}
  if(r.kind==='npc_ended'){partner=null;offer=null;npcClosed=true;}
  if(r.kind==='reopened'){closed=false;friendClosed=false;invited=false;offer=null;}
 }
 return {history,friend,partner,offer,closed,friendClosed,invited,npcClosed,last:history.at(-1)};
}
const local=(w,n)=>!n.transit&&n.location===w.location;
const available=n=>(n.psychology?.stress??0)<700&&(n.psychology?.fatigue??0)<700&&(n.relations.suspicion??0)<35&&(n.social?.hurt??0)<500;
const adult=n=>TEST_ACTOR_AGE>=18&&Number.isSafeInteger(n.social?.age)&&n.social.age>=18;
// Authored prototype preference: the outgoing sandbox master is open to
// romance, the reserved envoy is not. No preference is inferred from users.
const compatible=n=>adult(n)&&n.id==='n1'&&n.temperament==='outgoing'&&!Object.values(n.social.ties??{}).some(t=>t.partnered);
const friendReady=(w,n,h,e)=>local(w,n)&&available(n)&&!h.friendClosed&&!e.grievance&&e.positiveDays.size>=2&&(n.relations.trust??0)>=(n.temperament==='reserved'?15:10);
const romanceReady=(w,n,h,e)=>compatible(n)&&friendReady(w,n,h,e)&&!h.closed&&!h.npcClosed&&!!h.friend&&w.minute-h.friend.minute>=1440&&e.positiveDays.size>=5&&(n.relations.trust??0)>=25&&(n.relations.attachment??0)>=2;
const texts={friend:'Подтверждена взаимная дружба.',proposal:'NPC самостоятельно предложил романтические отношения; ответ не получен.',partner:'Подтверждено взаимное согласие на романтические отношения.',romance_closed:'Игрок обозначил романтическую границу.',friend_closed:'Игрок прекратил дружбу и романтические отношения.',reopened:'Игрок разрешил вновь обсуждать отношения; согласие не дано.',npc_ended:'NPC самостоятельно прекратил романтические отношения.'};
function record(seq,kind,refs){return {id:'turn-'+seq+'-bond-'+kind,text:texts[kind],refs:[...new Set(refs)]};}
export function bondResponse(memory,w,n,kind,choice,seq){
 if(!bondKinds.has(kind))return null;
 const h=bondHistory(memory,n),e=emotionalHistory(memory,n);
 const reply='turn-'+seq+'-reply',words='turn-'+seq+'-words';
 const say=(line,event,refs=[])=>({line:line?'— '+line:'',bond:event?record(seq,event,[choice==='respond'?reply:words,...refs]):null});
 // A player's explicit withdrawal is respected even if a co-located NPC
 // chooses not to speak. No response or feelings are invented for either side.
 if(kind==='romance_decline'||kind==='friend_decline'){
  const friendship=kind==='friend_decline',repeat=friendship?h.friendClosed:h.closed;
  return say(choice==='respond'?(repeat?'Я помню твоё решение.':friendship?'Понимаю. Не буду настаивать.':'Понимаю. Уважу твоё решение.'):'',repeat?null:friendship?'friend_closed':'romance_closed',h.last?[h.last.id]:[]);
 }
 if(choice!=='respond')return null;
 switch(kind){
  case 'bond_status':
   return say(h.partner?(e.grievance?'Мы в отношениях, но между нами остался конфликт.':'Мы договорились быть вместе.'):h.friend?(e.grievance?'Мы друзья, но доверие пострадало.':'Я считаю тебя другом.'):h.friendClosed?'Ты попросил прекратить дружбу.': 'Мы пока знакомые.');
  case 'bond_reopen':
   if(h.npcClosed)return say('Я решил не возобновлять романтические отношения.');
   if(!h.closed&&!h.friendClosed&&!h.invited)return say('Мы можем поговорить об этом, если захотим.');
   if(h.partner)return say('Мы уже договорились быть вместе.');
   if(h.offer&&w.minute-h.offer.minute<=1440)return say('Моё предложение ещё в силе. Ты можешь принять его или отказаться.');
   return say('Хорошо, можем обсудить это заново. Это ещё не согласие на отношения.','reopened',h.last?[h.last.id]:[]);
  case 'friend_offer':
   if(h.friend)return say('Мы уже друзья.');
   if(h.friendClosed)return say('Ты просил прекратить дружбу. Сначала уточним, что теперь готов обсуждать отношения.');
   if(!friendReady(w,n,h,e))return say('Мне нужно узнать тебя получше. Дружба требует времени и доверия.');
   return say(n.temperament==='reserved'?'Хорошо. Можешь считать меня другом.':'Да, давай дружить. Я рад нашему знакомству.','friend',e.history.filter(r=>r.outcome==='fulfilled').slice(-2).map(r=>r.id));
  case 'romance_offer':
  case 'romance_accept':{
   if(!adult(n))return say('Романтические отношения недоступны.');
   if(h.partner)return say('Мы уже договорились быть вместе.');
   if(h.npcClosed)return say('Я не хочу возобновлять романтические отношения.');
   if(h.closed)return say('Ты обозначил границу. Не будем её менять без отдельного разговора.');
   if(kind==='romance_accept'&&(!h.offer||w.minute-h.offer.minute>1440))return say('Сейчас нет действующего предложения.');
   if(!romanceReady(w,n,h,e))return say(!compatible(n)?'Я не хочу романтических отношений.':'Я пока не готов к романтическим отношениям.');
   return say('Да. Я тоже этого хочу. Давай попробуем быть вместе.','partner',[h.friend.id,...(h.offer?[h.offer.id]:[]),...e.history.filter(r=>r.outcome==='fulfilled').slice(-2).map(r=>r.id)]);
  }
 }
 return null;
}
export function bondInitiative(memory,w,n,seq){
 const h=bondHistory(memory,n),e=emotionalHistory(memory,n);
 if(h.partner&&local(w,n)&&available(n)&&e.grievance&&(n.relations.trust??0)<=0){
  const id='turn-'+seq+'-bond-ending';
  return {id,text:n.name+' обращается к тебе:\n— После того, что случилось, я не хочу продолжать романтические отношения.',bond:record(seq,'npc_ended',[id,h.partner.id,e.grievance.id])};
 }
 if(h.partner||h.invited||!romanceReady(w,n,h,e))return null;
 const id='turn-'+seq+'-bond-invitation';
 return {id,text:n.name+' обращается к тебе:\n— Мне нравится проводить с тобой время. Хочешь попробовать романтические отношения? Можешь отказаться.',bond:record(seq,'proposal',[id,h.friend.id])};
}
