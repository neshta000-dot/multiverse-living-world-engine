// Authored, bounded personality evolution for isolated artificial worlds.
// No personal profile, inferred player feelings or external model state.
import {npcContext} from './memory.js';
const categories=['practice','cooperation','kept','breach','repaired'];
const roleOf=n=>n.goals.includes('craft')?'artisan':n.goals.includes('learn')?'scholar':n.goals.includes('trade')?'merchant':'general';
const profiles={
 artisan:{self:'Я мастер. Мне нравится делать вещи своими руками.',values:'Я ценю качество работы и верность слову.',habit:'Обычно начинаю день с ремесла. Когда устаю, предпочитаю сделать перерыв.',aim:['Хочу выработать устойчивый ритм работы.','Хочу закрепить мастерство регулярной практикой.','Теперь хочу поддерживать мастерство и сотрудничать с другими.']},
 scholar:{self:'Я предпочитаю сначала разобраться, а уже потом действовать.',values:'Для меня важны знания и осторожность в выводах.',habit:'При возможности возвращаюсь к изучению техник и опытам.',aim:['Хочу регулярно заниматься исследованиями.','Хочу закрепить знания успешными опытами.','Теперь моя цель — поддерживать знания и не останавливаться на достигнутом.']},
 merchant:{self:'Я занимаюсь торговлей и ценю продуманные решения.',values:'Для меня важны честный обмен и надёжные договорённости.',habit:'Стараюсь заниматься делами, когда есть подходящие условия для торговли.',aim:['Хочу найти устойчивый способ вести дела.','Хочу закрепить надёжные торговые связи.','Теперь хочу сохранять устойчивость своих дел.']},
 general:{self:'Я стараюсь заниматься своими делами и не делать поспешных выводов.',values:'Для меня важны уважение и надёжность.',habit:'Стараюсь чередовать свои занятия с отдыхом.',aim:['Хочу наладить повседневные дела.','Хочу закрепить полезный распорядок.','Теперь хочу поддерживать достигнутое.']}
};
export function newPersonality(n){
 return {version:1,role:roleOf(n),experiences:Object.fromEntries(categories.map(k=>[k,{count:0,day:-1,ref:null}]))};
}
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function validatePersonality(n,w,m,enabled){
 const p=n.personality;if(p===undefined)return;
 const ok=enabled&&exact(p,['version','role','experiences'])&&p.version===1&&p.role===roleOf(n)&&exact(p.experiences,categories);
 if(!ok)throw Error('Invalid NPC personality');
 const known=npcContext(m,n.id);
 for(const [kind,e] of Object.entries(p.experiences)){
  if(!exact(e,['count','day','ref'])||!Number.isSafeInteger(e.count)||e.count<0||!Number.isSafeInteger(e.day)||e.day>Math.floor(w.minute/1440)||
   (e.count===0?e.day!==-1||e.ref!==null:e.day<0||e.count>e.day+1||!known.some(r=>r.id===e.ref&&r.kind==='personality'&&r.visibility==='hidden'&&r.text.startsWith(kind+':')&&r.game_time?.startsWith('День '+(e.day+1)+' '))))throw Error('Invalid personality experience');
 }
}
export function initializePersonalities(w){for(const n of w.npcs)n.personality??=newPersonality(n);}
const count=(p,k)=>p.experiences[k].count;
const stage=p=>count(p,'practice')>=7?2:count(p,'practice')>=3?1:0;
export function personalityBias(n){
 const p=n.personality;if(!p)return {openness:0,discipline:0};
 return {openness:Math.max(-24,Math.min(12,2*count(p,'cooperation')+2*count(p,'kept')+count(p,'repaired')-4*count(p,'breach'))),discipline:Math.min(12,count(p,'practice')*2)};
}
// Each category earns at most one change per game day. Origin is a real
// completed event or canonical emotional outcome, not a user's assertion.
export function recordPersonality(n,kind,minute,ref,id){
 const p=n.personality;if(!p||!categories.includes(kind))return null;
 const day=Math.floor(minute/1440),e=p.experiences[kind];
 if(e.day>=day)return null;
 const before=stage(p);
 e.count++;e.day=day;e.ref=id;
 const after=stage(p);
 const description={practice:'подтверждённая профессиональная практика',cooperation:'сотрудничество с другим NPC',kept:'подтверждённое выполненное обещание',breach:'подтверждённый отказ от обещания или нарушение договорённости',repaired:'подтверждённое примирение'}[kind];
 return {id,refs:[ref],text:kind+': '+description+(after!==before?'; новый этап собственной цели':'')+'.',milestone:after!==before};
}
const lookup=new Map([
 ['расскажи о себе','self'],['какой у тебя характер','self'],
 ['что для тебя важно','values'],['во что ты веришь','values'],
 ['какие у тебя привычки','habit'],['чем ты обычно занимаешься','habit'],
 ['какая у тебя цель','aim'],['о чем ты мечтаешь','aim'],['какие у тебя планы','aim'],
 ['как ты изменился','growth'],['как ты изменилась','growth']
]);
export const personalityIntent=x=>lookup.has(x)?'personality_'+lookup.get(x):null;
// Alternative lines carry the same authored facts. A previous public reply
// can vary the wording, never the NPC's beliefs, goals or emotional outcomes.
const alternatives={
 artisan:{self:'Ремесло — моё дело. Люблю работать руками.',values:'Хорошая работа и умение держать слово — вот что я ценю.',habit:'День обычно начинаю с работы. Если устал, делаю перерыв.',aim:['Хочу наладить ровный рабочий распорядок.','Хочу отточить своё ремесло регулярной практикой.','Хочу сохранить мастерство и работать вместе с другими.']},
 scholar:{self:'Мне привычнее сначала понять, с чем имею дело, и лишь потом действовать.',values:'Мне важны знания и взвешенные выводы.',habit:'Когда есть возможность, занимаюсь техниками и опытами.',aim:['Хочу сделать исследования регулярным занятием.','Хочу закрепить свои знания удачными опытами.','Хочу сохранить знания и продолжать развиваться.']},
 merchant:{self:'Моё дело — торговля. Предпочитаю обдумывать решения.',values:'Честная торговля и договорённости, на которые можно положиться, для меня важны.',habit:'Занимаюсь торговыми делами, когда условия позволяют.',aim:['Хочу наладить устойчивое ведение дел.','Хочу укрепить надёжные связи в торговле.','Хочу, чтобы мои дела и дальше шли устойчиво.']},
 general:{self:'Предпочитаю заниматься своими делами и не спешить с выводами.',values:'Ценю уважение и надёжность.',habit:'Стараюсь находить время и для дел, и для отдыха.',aim:['Хочу наладить свой быт.','Хочу привыкнуть к полезному распорядку.','Хочу сохранить то, чего уже достиг.']}
};
export function personalityResponse(n,kind,memory){
 const p=n.personality;if(!p||!kind.startsWith('personality_'))return null;
 const k=kind.slice(12),a=profiles[p.role],bias=personalityBias(n);
 let line;
 if(k==='self')line=a.self;
 if(k==='values')line=a.values+(bias.openness<0?' Но теперь я осторожнее отношусь к обещаниям.':'');
 if(k==='habit')line=a.habit;
 if(k==='aim')line=a.aim[stage(p)];
 if(k==='growth'){
  const parts=[];
  if(stage(p)>0)parts.push('Регулярные занятия помогли мне стать собраннее.');
  if(bias.openness<0)parts.push('После прошлых разочарований я стал осторожнее в общении.');
  else if(bias.openness>=6)parts.push('Совместные дела показали мне, что людям можно доверять чаще.');
  line=parts.join(' ')||'Пока я не заметил больших перемен в себе.';
 }
 if(line&&memory&&k!=='growth'){
  const b=alternatives[p.role];let alternate=k==='aim'?b.aim[stage(p)]:b[k];
  if(k==='values'&&bias.openness<0)alternate+=' Но теперь я осторожнее отношусь к обещаниям.';
  const last=npcContext(memory,n.id).filter(r=>r.visibility==='player'&&r.kind==='dialogue'&&r.id.endsWith('-reply')&&r.text.startsWith(n.name+': слушает обращение.\n')&&[line,alternate].some(t=>r.text.endsWith('\n— '+t))).sort((a,b)=>Number(b.id.split('-')[1])-Number(a.id.split('-')[1]))[0];
  if(last?.text.endsWith('\n— '+line))line=alternate;
 }
 return line?{line:'— '+line}:null;
}
