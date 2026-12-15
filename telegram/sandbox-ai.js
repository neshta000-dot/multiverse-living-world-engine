// Opt-in synthetic narration. Only engine-issued facts and authored phrase
// candidates leave the Worker; model outputs are bounded selections, not prose.
import {NPC_LINES} from './dialogue.js';
import {requestAIJson} from './ai-json.js';
import {renderScene,sceneFacts} from './narrative.js';
import {simulateTurn} from './simulation.js';
import {prosePreview} from './dynamic.js';
const exact=(o,keys)=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const source=s=>s?.story_id==='synthetic-server-save'&&s?.consentAt==='synthetic'&&s?.confirmed===true&&s?.storyStatus==='active';
const intent=words=>{
 const x=String(words).trim().toLowerCase();
 if(/^(привет|здравствуй|добрый день|доброе утро)([!., ]|$)/u.test(x))return 'greeting';
 if(/(?:^|[^а-яё])(помощь|помоги|помочь)(?:$|[^а-яё])/u.test(x))return 'help';
 if(x.includes('?'))return 'question';
 return 'other';
};
// No substitution of names, amounts, time, dialogue or choices. Alternative
// phrasings are authored rules for exact record shapes, not arbitrary model text.
export function phraseOptions(r){
 const t=r.text,variants=[t];
 const weather=/^Погода: ([^.]+)\. Местность: ([^.]+)\.$/u.exec(t);
 if(r.kind==='world'&&weather)variants.push('Погода — '+weather[1]+'. Тип местности — '+weather[2]+'.');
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
export async function sandboxAITurn(state,input,ai,{literary=false}={}){
 if(!source(state))throw Error('Synthetic state required');
 let result=simulateTurn(state,input,{npcVariant:0}),dialogue='not-needed',prose='not-needed';
 if(!result.changed)return {...result,scene:renderScene(state,result)};
 const plan=result.reactionPlan;
 if(input.kind==='talk'&&plan){
  const npc=state.simulation.npcs.find(n=>n.id===input.npc);
  const candidates=plan.options.flatMap(action=>NPC_LINES[action].map((line,i)=>({id:action+':'+i,action,variant:i,line})));
  const ids=candidates.map(x=>x.id);
  try{
   const pick=await requestAIJson(ai,{
    system:'Choose a permitted reaction and natural Russian reply suited to the synthetic NPC temperament and broad dialogue intent. Never make promises or add facts; return only a candidate ID. Prefer the engine recommendation unless context warrants another permitted choice.',
    user:JSON.stringify({intent:intent(input.words),temperament:npc.temperament,preferred:plan.preferred,candidates}),
    schema:{type:'object',properties:{candidate:{type:'string',enum:ids}},required:['candidate'],additionalProperties:false},
    validate:o=>exact(o,['candidate'])&&ids.includes(o.candidate)
   });
   const chosen=candidates.find(c=>c.id===pick.candidate);
   result=simulateTurn(state,input,{npcChoice:chosen.action,npcVariant:chosen.variant});
   dialogue='ai';
  }catch{dialogue='fallback'}
 }
 const facts=sceneFacts(state,result);
 let wording=null;
 // Large scenes retain all engine facts and skip expensive model selection.
 if(facts.length&&facts.length<=18){
  const options=facts.map((r,i)=>({index:i,kind:r.kind,variants:phraseOptions(r)}));
  if(options.some(o=>o.variants.length>1)){
   try{
    const pick=await requestAIJson(ai,{
     system:'Select the most natural Russian wording for each chronological fictional scene fact. Each index must occur exactly once, in supplied order. Output only an array of integer variant indices in the JSON object. Never rewrite text or add facts.',
     user:JSON.stringify({location:result.view.location,time:result.view.time,options}),
     schema:{type:'object',properties:{variants:{type:'array',items:{type:'integer',minimum:0,maximum:1},minItems:options.length,maxItems:options.length}},required:['variants'],additionalProperties:false},
     validate:o=>exact(o,['variants'])&&Array.isArray(o.variants)&&o.variants.length===options.length&&o.variants.every((v,i)=>Number.isInteger(v)&&v>=0&&v<options[i].variants.length),
     maxTokens:160
    });
    wording=pick.variants.map((v,i)=>options[i].variants[v]);prose='ai';
   }catch{prose='fallback'}
  }
 }
 let scene=renderScene(state,result,wording);
 // Optional creative experiment: reviewed but never authoritative. It cannot
 // introduce state changes, and is not indexed into world or NPC memory.
 if(literary&&facts.length&&facts.length<=12){
  const p=await prosePreview(ai,state,result,{name:result.view.world?.name||'Учебный мир',law:'Только подтверждённые факты учебного мира, никаких новых событий.'});
  if(p.source==='ai')scene+='\n\nЛитературный ИИ-черновик (модельная проверка; не игровой факт):\n'+p.draft;
  else scene+='\n\nЛитературный черновик отклонён или недоступен.';
 }
 const label=dialogue==='ai'||prose==='ai'?'ИИ: проверенные варианты формулировок.' : dialogue==='fallback'||prose==='fallback'?'ИИ недоступен или ответ отклонён; использованы факты движка.':'ИИ не требовался; использованы факты движка.';
 return {...result,scene:scene+'\n\n'+label,dialogue,prose};
}
