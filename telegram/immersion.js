// Bounded contextual projection for artificial scenes. Never forward raw player
// utterances, internal NPC knowledge, relationship scores, or historical drafts.
import {memoryFor,records,publicMemory} from './memory.js';
import {conversationIntent} from './conversation.js';
export function speechIntent(words){
 const x=String(words).trim().toLowerCase();
 const intent=conversationIntent(words);if(intent)return intent.kind;
 if(/^(привет|здравствуй|добрый день|доброе утро)([!., ]|$)/u.test(x))return 'greeting';
 if(/^(спасибо|благодарю)([!., ]|$)/u.test(x))return 'thanks';
 if(/^(до свидания|до встречи|прощай)([!., ]|$)/u.test(x))return 'farewell';
 if(/(?:^|[^а-яё])(помощь|помоги|помочь)(?:$|[^а-яё])/u.test(x))return 'help';
 if(x.includes('?'))return 'question';
 return 'other';
}
const turn=r=>Number(/^turn-(\d+)-/.exec(r.id)?.[1]??-1);
export function dialogueContext(state,npc,category=null){
 const m=memoryFor(state),known=new Set(m.npc_memory[npc.id]?.known_record_ids??[]);
 const visible=records(m).filter(r=>r.visibility==='player'&&r.kind==='dialogue'&&known.has(r.id)&&r.status==='observed');
 const byId=new Map(visible.map(r=>[r.id,r]));
 const history=[];let relevant=null;
 for(const r of visible.filter(r=>r.id.endsWith('-reply')&&turn(r)>=0).sort((a,b)=>turn(b)-turn(a))){
  const word=byId.get('turn-'+turn(r)+'-words');
  if(!word||!r.refs.includes(word.id)||!word.text.startsWith('Слова игрока: '))continue;
  const line=r.text.split('\n').at(-1);
  // Only engine-authored canonical lines can be exposed, and only after
  // the caller checks against the allowed phrase catalogue.
  const reaction=/^(?:[^\n]+: )?(слушает обращение\.|прекращает общение\.|наблюдает\.|продолжает свои дела\.)$/u.exec(r.text.split('\n')[0])?.[1];
  const item={intent:speechIntent(word.text.slice('Слова игрока: '.length)),reaction:reaction??'unknown',line:line.startsWith('— ')?line:'',turn:turn(r)};
  if(history.length<3)history.push(item);
  if(!relevant&&category&&category!=='other'&&item.intent===category)relevant=item;
  if(history.length===3&&(!category||category==='other'||relevant))break;
 }
 // Preserve the two most recent valid exchanges; an older same-category
 // memory may replace only the third slot. Never increase the AI data budget.
 if(relevant&&history.length===3&&!history.includes(relevant))history[2]=relevant;
 return {history,style:({reserved:'сдержанный, краткий',outgoing:'открытый, разговорный',neutral:'спокойный, деловой'})[npc.temperament]??'нейтральный'};
}
export function sceneAtmosphere(view){
 const g=view.geography;
 if(!g||typeof g.calendar?.daylight!=='boolean')return [];
 const period=g.calendar.daylight?'Сейчас светлое время суток.':'Сейчас тёмное время суток.';
 const temperature=Number.isInteger(g.weather?.temperature)?'Температура воздуха: '+g.weather.temperature+' °C.':null;
 return [period,temperature].filter(Boolean);
}
export function sceneContinuity(before,result){
 const last=before.simulation.turn;
 // Only turn categories and public location/time are provided as past
 // context. No historical prose, secrets, or literal dialogue are needed.
 const prior=records(publicMemory(memoryFor(before))).filter(r=>turn(r)===last&&r.kind!=='profile'&&!r.id.endsWith('-words'));
 const sameLocation=before.simulation.location===result.state.simulation.location;
 return {sameLocation,elapsedMinutes:result.state.simulation.minute-before.simulation.minute,previousKinds:[...new Set(prior.map(r=>r.kind))].slice(0,8),previousTurn:last>0};
}
