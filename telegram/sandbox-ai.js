// Opt-in synthetic narration. Only engine-issued facts and authored phrase
// candidates leave the Worker; experimental prose never enters canonical memory.
import {NPC_LINES} from './dialogue.js';
import {requestAIJson} from './ai-json.js';
import {renderScene,sceneFacts} from './narrative.js';
import {simulateTurn} from './simulation.js';
import {prosePreview,proseFailureText} from './dynamic.js';
import {dialogueContext,speechIntent,sceneAtmosphere} from './immersion.js';
import {renderCleanScene} from './story-render.js';
const exact=(o,keys)=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const source=s=>s?.story_id==='synthetic-server-save'&&s?.consentAt==='synthetic'&&s?.confirmed===true&&s?.storyStatus==='active';
// Restrict response variants by broad speech act; no actual player text leaves this module.
const responseVariants={greeting:[2,6,0,1],thanks:[7,0],farewell:[9,0],help:[8,10,3,0],question:[1,4,5,11,0],other:[0,1,3,4]};
const styleOrder={
 reserved:[16,17,18,0,4,9,7,8,10,11,12,14,15,1,3,2,6,5,13],
 outgoing:[6,2,13,12,3,10,15,8,7,9,1,5,14,11,0,4,16,17,18],
 neutral:[1,4,18,11,5,8,14,15,2,0,7,9,3,6,10,12,13,16,17]
};
export function dialogueCandidates(state,npc,plan,category){
 const context=dialogueContext(state,npc,category),history=context.history;
 const last=history[0];
 const previousResponse=last?.reaction==='слушает обращение.';
 const extra=category==='greeting'&&last?.intent==='greeting'&&previousResponse?[12]:category==='question'&&last?.intent==='question'&&previousResponse?[14]:category==='help'&&last?.intent==='help'&&previousResponse?[15]:[];
 const styleExtra=category==='greeting'&&npc.temperament==='reserved'?[18]:category==='question'&&npc.temperament==='reserved'?[17]:category==='other'&&last&&previousResponse?[16,13]:[];
 const allowed=[...(responseVariants[category]??responseVariants.other),...extra,...styleExtra];
 const seen=new Set(history.map(h=>h.line));
 const choices=plan.options.flatMap(action=>{
  let variants=NPC_LINES[action].map((line,i)=>({id:action+':'+i,action,variant:i,line})).filter(c=>action!=='respond'||allowed.includes(c.variant));
  if(action==='respond'){
   const order=styleOrder[npc.temperament]??styleOrder.neutral;
   variants.sort((a,b)=>(extra.includes(b.variant)-extra.includes(a.variant))||order.indexOf(a.variant)-order.indexOf(b.variant));
  }else if(action==='withdraw'||action==='pursue_goal'){
   if(npc.temperament==='outgoing')variants.sort((a,b)=>b.variant-a.variant);
   if(npc.temperament==='neutral')variants.sort((a,b)=>Math.abs(a.variant-1)-Math.abs(b.variant-1));
  }
  const fresh=variants.filter(c=>!seen.has(c.line));
  if(fresh.length)return fresh;
  // If the bounded catalogue is exhausted, avoid the most recent line
  // where possible rather than preventing an otherwise permitted action.
  const other=variants.filter(c=>c.line!==last?.line);
  return other.length?other:variants;
 });
 const safeHistory=history.map(({intent,reaction,line})=>({intent,reaction,...(Object.values(NPC_LINES).some(lines=>lines.includes(line))?{line}:{})}));
 return {choices,context:{style:context.style,recent:safeHistory}};
}
// No substitution of names, amounts, time, dialogue or choices. Alternative
// phrasings are authored rules for exact record shapes, not arbitrary model text.
export function phraseOptions(r){
 const t=r.text,variants=[t];
 const weather=/^Погода: ([^.]+)\. Местность: ([^.]+)\.$/u.exec(t);
 if(r.kind==='world'&&weather){
  variants.push('Погода — '+weather[1]+'. Тип местности — '+weather[2]+'.');
  const terrain={'Равнина':'На равнине','Лес':'В лесу','Горы':'В горах','Побережье':'На побережье','Берег':'На берегу','Лесная долина':'В лесной долине'}[weather[2]];
  const sky={'Ясно':'ясно','Облачно':'облачно','Дождь':'идёт дождь','Снег':'идёт снег','Туман':'стоит туман','Буря':'бушует буря'}[weather[1]];
  if(terrain&&sky)variants.push(terrain+' '+sky+'.');
 }
 if(r.kind==='location'&&t==='Осмотр местности завершён.')variants.push('Осмотр окрестностей завершён.');
 if(r.kind==='location'&&t==='Новых путей не обнаружено.')variants.push('Новые маршруты не обнаружены.');
 if(r.kind==='location'&&t.startsWith('Прибытие: '))variants.push('Место прибытия — '+t.slice(10)+'.');
 const alliance=/^(.+): заключён союз\.$/u.exec(t);
 if(r.kind==='world'&&alliance)variants.push('Заключён союз: '+alliance[1]+'.');
 const occupation=/^(.+): занимается ремеслом\.$/u.exec(t);
 if(r.kind==='npc'&&occupation)variants.push(occupation[1]+' занимается ремеслом.');
 // Actual reported NPC reply is immutable; only presentation can vary.
 if(r.kind==='dialogue'){
  const m=/^([^\n]+): (слушает обращение\.|прекращает общение\.|наблюдает\.|продолжает свои дела\.)(\n[\s\S]*)?$/u.exec(t);
  if(m)variants.push(m[1]+' '+m[2]+(m[3]||''));
 }
 return [...new Set(variants)];
}
export function storyPhraseOptions(r){
 if(r.id.endsWith('-observation')&&r.text==='Осмотр местности завершён.')return ['Ты заканчиваешь осмотр окрестностей.','Ты завершаешь осмотр местности.'];
 const options=phraseOptions(r);
 // In the clean interface favor natural alternatives; unknown shapes retain
 // their exact text. No authored fact can be omitted by the model.
 if(options.length>1&&r.kind==='world'&&r.id.endsWith('-nature')&&options.length===3)return [options[2]];
 return options.length>1?options.slice(1):options;
}
export async function sandboxAITurn(state,input,ai,{literary=false,clean=false}={}){
 if(!source(state))throw Error('Synthetic state required');
 let result=simulateTurn(state,input,{npcVariant:0}),dialogue='not-needed',prose='not-needed';
 if(!result.changed)return {...result,scene:renderScene(state,result)};
 const plan=result.reactionPlan;
 if(input.kind==='talk'&&plan){
  const npc=state.simulation.npcs.find(n=>n.id===input.npc);
  const category=speechIntent(input.words);
  const {choices:candidates,context}=dialogueCandidates(state,npc,plan,category);
  const fallback=candidates.find(c=>c.action===plan.preferred);
  const ids=candidates.map(x=>x.id);
  try{
   const pick=await requestAIJson(ai,{
    system:'Choose a permitted reaction and natural Russian reply suited to the synthetic NPC temperament and broad dialogue intent. Never make promises or add facts; return only a candidate ID. Prefer the engine recommendation unless context warrants another permitted choice. Respect the character voice and bounded dialogue context (the third exchange may be an older relevant memory); past exchanges are not new events. Prefer earlier ranked candidates when equally suitable.',
    user:JSON.stringify({intent:category,temperament:npc.temperament,preferred:plan.preferred,context,candidates}),
    schema:{type:'object',properties:{candidate:{type:'string',enum:ids}},required:['candidate'],additionalProperties:false},
    validate:o=>exact(o,['candidate'])&&ids.includes(o.candidate)
   });
   const chosen=candidates.find(c=>c.id===pick.candidate);
   result=simulateTurn(state,input,{npcChoice:chosen.action,npcVariant:chosen.variant});
   dialogue='ai';
  }catch{result=simulateTurn(state,input,{npcChoice:fallback.action,npcVariant:fallback.variant});dialogue='fallback'}
 }
 const facts=sceneFacts(state,result);
 let wording=null;
 // Large scenes retain all engine facts and skip expensive model selection.
 if(!literary&&facts.length&&facts.length<=18){
  const options=facts.map((r,i)=>({index:i,kind:r.kind,variants:clean?storyPhraseOptions(r):phraseOptions(r)}));
  if(options.some(o=>o.variants.length>1)){
   try{
    const pick=await requestAIJson(ai,{
     system:'Select the most natural Russian wording for each chronological fictional scene fact. Each index must occur exactly once, in supplied order. Output only an array of integer variant indices in the JSON object. Never rewrite text or add facts.',
     user:JSON.stringify({location:result.view.location,time:result.view.time,options}),
     schema:{type:'object',properties:{variants:{type:'array',items:{type:'integer',minimum:0,maximum:Math.max(...options.map(o=>o.variants.length-1))},minItems:options.length,maxItems:options.length}},required:['variants'],additionalProperties:false},
     validate:o=>exact(o,['variants'])&&Array.isArray(o.variants)&&o.variants.length===options.length&&o.variants.every((v,i)=>Number.isInteger(v)&&v>=0&&v<options[i].variants.length),
     maxTokens:160
    });
    wording=pick.variants.map((v,i)=>options[i].variants[v]);prose='ai';
   }catch{prose='fallback'}
  }
 }
 // Prose mode always has a fluent, deterministic representation of the
 // approved facts. Unknown record shapes remain verbatim; no fact is dropped.
 if(clean){
  if(!wording)wording=facts.map(r=>storyPhraseOptions(r)[0]);
  return {...result,scene:renderCleanScene(state,result,facts,wording),sceneWording:wording,dialogue,prose};
 }
 if(literary)wording=facts.map(r=>phraseOptions(r).at(-1));
 let scene=renderScene(state,result,wording);
 if(literary){
  if(!facts.length&&result.state.simulation.minute>state.simulation.minute){
   const elapsed=result.state.simulation.minute-state.simulation.minute;
   scene=scene.replace('\n\nЧто делаешь дальше?','\n\nПрошло '+elapsed+' мин. игрового времени.\n\nЧто делаешь дальше?');
  }
  // Scene atmosphere is derived from the current public geography only.
  const atmosphere=sceneAtmosphere(result.view);
  if(atmosphere.length)scene=scene.replace(result.view.location+' · '+result.view.time,result.view.location+' · '+result.view.time+'\n\n'+atmosphere.join(' '));
  const p=await prosePreview(ai,state,result,{name:result.view.world?.name||'Учебный мир',law:'Только подтверждённые факты учебного мира, никаких новых событий.'});
  // The main scene remains factual. Drafts are explicitly separated and
  // rejected drafts are never displayed, logged or persisted.
  const block=p.source==='ai'?'Литературный ИИ-черновик (модельная проверка; не игровой факт):\n'+p.draft+'\nПопыток генерации: '+p.attempts+'.':'Резервное повествование по фактам движка.\nПричина: '+proseFailureText(p);
  const prompt=result.view.decision?'Какое решение принимаешь?':'Что делаешь дальше?';
  const pos=scene.lastIndexOf(prompt);
  scene=pos>=0?scene.slice(0,pos)+block+'\n\n'+scene.slice(pos):scene+'\n\n'+block;
  return {...result,scene,dialogue,prose:p.source};
 }
 const label=dialogue==='ai'||prose==='ai'?'ИИ: проверенные варианты формулировок.' : dialogue==='fallback'||prose==='fallback'?'ИИ недоступен или ответ отклонён; использованы факты движка.':'ИИ не требовался; использованы факты движка.';
 return {...result,scene:scene+'\n\n'+label,dialogue,prose};
}
