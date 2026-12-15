// Single-pass presentation of an artificial scene. No prose draft is used as
// the sole source of facts. Every event remains in order, with exact quotes,
// numbers and player decisions. Only audited phrase variants can be selected.
import {sceneAtmosphere} from './immersion.js';
const environment=r=>r.id.endsWith('-perception')||r.id.endsWith('-nature')||r.id.endsWith('-observation');
const capitalize=s=>s.charAt(0).toUpperCase()+s.slice(1);
function joinDialogue(reply,cue){
 const [first,...lines]=reply.split('\n'),name=/^([^:\n]+):? (?:слушает обращение\.|прекращает общение\.|наблюдает\.|продолжает свои дела\.)$/u.exec(first)?.[1];
 // Only collapse the actor label for a known associated sensory record.
 const cleanName=name?.replace(/:$/,'');
 if(!cleanName||!cue.startsWith(cleanName+': ')&&!cue.startsWith(cleanName+' произносит реплику '))return null;
 const normalized=cue.split('. ').map(x=>{
  if(x.startsWith(cleanName+': '))return capitalize(x.slice(cleanName.length+2));
  if(x.startsWith(cleanName+' произносит реплику '))return capitalize(x.slice(cleanName.length+1));
  return x;
 }).join('. ');
 // Turn the canonical listening + audible response into one naturally
 // introduced utterance. Preserve gestures and tones without restating listening.
 if(lines[0]?.startsWith('— ')&&first.endsWith('слушает обращение.')){
  const tone=/Произносит реплику (разговорным тоном|сдержанным тоном|ровным тоном)\.$/u.exec(normalized);
  if(tone){
   const gesture=normalized.slice(0,tone.index).trim();
   const manner={'разговорным тоном':'','сдержанным тоном':'сдержанно','ровным тоном':'ровно'}[tone[1]];
   const lead=gesture?cleanName+' '+gesture.charAt(0).toLowerCase()+gesture.slice(1):cleanName;
   return [gesture?lead+(manner?' Затем отвечает '+manner+':':''):lead+(manner?' отвечает '+manner:'')+':',...lines].join('\n');
  }
 }
 return [first+' '+normalized,...lines].join('\n');
}
const darkness='В темноте различать детали окружения труднее.';
const darkCue=r=>r.kind==='perception'&&r.id.endsWith('-perception')&&r.text.includes(darkness);
const atmosphereText=s=>s==='Сейчас тёмное время суток.'?'Сейчас темно.':s==='Сейчас светлое время суток.'?'Сейчас светло.':s.replace(/^Температура воздуха: /u,'Температура воздуха — ');
function appendFacts(lines,facts,wording,select=(r,text)=>text){
 let env=[];
 const flush=()=>{if(env.length){lines.push(env.join(' '));env=[]}};
 for(let i=0;i<facts.length;i++){
  const r=facts[i],text=select(r,wording?.[i]??r.text),next=facts[i+1];
  if(text===null)continue;
  // Redundant agreement summaries are kept in canonical memory and
  // diagnostic views. Hide them in the clean scene only when the exact
  // corresponding spoken confirmation conveys the same outcome.
  if(r.kind==='agreement'){
   const prior=facts.slice(0,i).find(p=>p.kind==='dialogue'&&p.id.endsWith('-reply')&&r.refs.includes(p.id));
   if(prior&&(r.text.includes(': услышано обещание игрока продолжить разговор позже.')&&prior.text.endsWith('— Хорошо. Буду помнить об этом.')||
     r.text.includes(': обещание продолжить разговор выполнено.')&&prior.text.endsWith('— Слово сдержано. Продолжим.')||
     r.text.includes(': игрок явно отказался от данного обещания.')&&prior.text.endsWith('— Жаль. Теперь на твоё обещание нельзя рассчитывать.')||
     r.text.includes(': встреча отменена по обращению игрока.')&&prior.text.endsWith('— Понял. Тогда отменяем встречу.')||
     /^Встреча с .+ состоялась\.$/u.test(r.text)&&prior.text.endsWith('— Хорошо, мы встретились. О чём поговорим?')||
     /: согласована встреча — (День \d+ \d\d:\d\d)\.$/u.exec(r.text)?.[1]&&prior.text.endsWith('— Договорились. Встретимся здесь: '+/: согласована встреча — (День \d+ \d\d:\d\d)\.$/u.exec(r.text)[1]+'.')))continue;
  }
  if(environment(r)){env.push(text);continue}
  flush();
  if(r.kind==='dialogue'&&r.id.endsWith('-reply')&&next?.kind==='perception'&&next.id.endsWith('-nonverbal')&&next.refs.includes(r.id)){
   const joined=joinDialogue(text,wording?.[i+1]??next.text);
   if(joined){lines.push(joined);i++;continue}
  }
  lines.push(text);
 }
 flush();
}
function appendPrompt(lines,view,dialogue=false){
 const d=view.decision;
 if(d)lines.push(d.text,...d.options.map(o=>'• '+o.text),'Какое решение принимаешь?');
 else lines.push(dialogue?'Что скажешь или сделаешь дальше?':'Что делаешь дальше?');
}
export function renderCleanScene(before,result,facts,wording){
 const lines=[result.view.location+' · '+result.view.time];
 const atmosphere=sceneAtmosphere(result.view).filter(s=>!(facts.some(darkCue)&&s==='Сейчас тёмное время суток.')).map(atmosphereText);
 if(atmosphere.length)lines.push(atmosphere.join(' '));
 appendFacts(lines,facts,wording);
 if(!facts.length&&result.state.simulation.minute>before.simulation.minute)lines.push('Прошло '+(result.state.simulation.minute-before.simulation.minute)+' мин. игрового времени.');
 appendPrompt(lines,result.view,facts.some(r=>r.kind==='dialogue'&&r.id.endsWith('-reply')&&r.text.includes('\n— ')));
 return lines.join('\n\n');
}

// A single narrative for one explicit bounded request, never a new game turn.
// Keep distinct canonical events even if their words match. Suppress only
// unchanged local environmental observations, never dialogue or choices.
const quantity=(n,one,few,many)=>n+' '+(n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?few:many);
const elapsedText=n=>[n>=60?quantity(Math.floor(n/60),'час','часа','часов'):'',n%60?quantity(n%60,'минута','минуты','минут'):''].filter(Boolean).join(' ');

// Presentation memory is bounded, separate from canonical world/memory, and
// anchored to exactly one synthetic snapshot. No generated prose or user text.
export function validNarrationContext(c,state){
 const w=state?.simulation;
 return !!c&&!!w&&state.story_id==='synthetic-server-save'&&state.consentAt==='synthetic'&&state.confirmed===true&&state.storyStatus==='active'&&
  c.version===1&&c.turn===w?.turn&&c.minute===w?.minute&&c.location===w?.location&&
  typeof c.observed==='boolean'&&[c.nature,c.perception].every(v=>v===null||typeof v==='string'&&v.length<=2000)&&
  Object.keys(c).length===7;
}
const natureKey=g=>JSON.stringify([g?.weather?.name,g?.terrain]);
const sensoryKey=g=>JSON.stringify([g?.calendar?.daylight,g?.weather?.name,g?.terrain]);
export function renderContextScene(initialView,frames,{requested=frames.length,reason='',context=null,sequence=true}={}){

 if(!frames.length)throw Error('Empty continuous scene');
 const end=frames.at(-1).result.view;
 const place=initialView.location===end.location?end.location:initialView.location+' → '+end.location;
 const time=initialView.time===end.time?end.time:initialView.time+' → '+end.time;
 const lines=[sequence||initialView.location!==end.location?place+' · '+time:end.location+' · '+end.time];
 const prior=validNarrationContext(context,frames[0].before)?context:null;
 let lastLocation=prior?.location,lastAtmosphere=prior?sceneAtmosphere(initialView):[],
  lastGeo=prior?initialView.geography:null,lastNature=prior?.nature??undefined,lastPerception=prior?.perception??undefined,
  lastObservationLocation=prior?.observed?prior.location:undefined;

 for(const {before,result,facts,wording,input} of frames){
  const location=result.state.simulation.location,g=result.view.geography;
  const same=location===lastLocation;
  const knownTerrain=lastNature!==undefined;
  const changedWeather=same&&lastGeo?.weather?.name&&g?.weather?.name&&lastGeo.weather.name!==g.weather.name;
  if(!same||natureKey(g)!==natureKey(lastGeo))lastNature=undefined;
  if(!same||sensoryKey(g)!==sensoryKey(lastGeo))lastPerception=undefined;
  if(!same)lastObservationLocation=undefined;
  const atmosphere=sceneAtmosphere(result.view);
  const freshAtmosphere=atmosphere.filter(s=>(!same||!lastAtmosphere.includes(s))&&!(facts.some(darkCue)&&s==='Сейчас тёмное время суток.')).map(s=>{
   if(same&&lastGeo?.calendar?.daylight===false&&s==='Сейчас светлое время суток.')return 'Рассвело.';
   if(same&&lastGeo?.calendar?.daylight===true&&s==='Сейчас тёмное время суток.')return 'Стемнело.';
   return atmosphereText(s);
  });
  if(changedWeather&&!facts.some(r=>r.kind==='world'&&r.id.endsWith('-nature'))){
   freshAtmosphere.push('Погода изменилась: '+g.weather.name+'.');
   lastNature='Погода: '+g.weather.name+'. Местность: '+g.terrain+'.';
   // Only weather was narrated, not new terrain. It is unchanged at this site.
   if(!knownTerrain||lastGeo?.terrain!==g.terrain)lastNature=undefined;
  }
  // For arrivals, place local conditions after the confirmed arrival, not
  // before the route event. For stationary actions use the current conditions.
  if(freshAtmosphere.length&&same)lines.push(freshAtmosphere.join(' '));
  if(freshAtmosphere.length&&lastLocation===undefined&&before.simulation.location===location)lines.push(freshAtmosphere.join(' '));
  const countBefore=lines.length;
  appendFacts(lines,facts,wording,(r,text)=>{
   if(r.kind==='world'&&r.id.endsWith('-nature')){
    if(lastNature===r.text)return null;
    lastNature=r.text;
    if(changedWeather&&knownTerrain&&lastGeo?.terrain===g.terrain)return 'Погода изменилась: '+g.weather.name+'.';
   }
   if(r.kind==='perception'&&r.id.endsWith('-perception')){
    if(lastPerception===r.text)return null;
    lastPerception=r.text;
    // A preceding wait may already have described the same darkness. Keep
    // any additional sensory sentences from the new observation.
    if(same&&lastGeo?.calendar?.daylight===true&&g?.calendar?.daylight===false&&text.startsWith(darkness))return 'Стемнело, различать детали окружения труднее.'+text.slice(darkness.length);
    if(same&&lastAtmosphere.includes('Сейчас тёмное время суток.')&&g?.calendar?.daylight===false&&darkCue(r)&&text.startsWith(darkness)){
     return text.slice(darkness.length).trim()||null;
    }
   }
   if(r.kind==='location'&&r.id.endsWith('-move')&&r.text.startsWith('Прибытие: '))return 'Ты добираешься до места назначения: '+r.text.slice('Прибытие: '.length)+'.';
   if(r.kind==='location'&&r.id.endsWith('-observation')&&r.text==='Осмотр местности завершён.'){
    const repeated=lastObservationLocation===location;
    lastObservationLocation=location;
    if(repeated)return 'Ты снова осматриваешь окрестности.';
   }
   return text;
  });
  if(freshAtmosphere.length&&!same&&before.simulation.location!==location)lines.push(freshAtmosphere.join(' '));
  const elapsed=result.state.simulation.minute-before.simulation.minute;
  if(elapsed>0&&(input.kind==='wait'||lines.length===countBefore))lines.push('Проходит '+elapsedText(elapsed)+'.');
  lastLocation=location;lastAtmosphere=atmosphere;lastGeo=g;
 }
 if(reason)lines.push('Обработано '+frames.length+' из '+requested+' действий. Остальные действия не выполнены. '+reason);
 appendPrompt(lines,end,frames.at(-1).facts.some(r=>r.kind==='dialogue'&&r.id.endsWith('-reply')&&r.text.includes('\n— ')));
 const w=frames.at(-1).result.state.simulation;
 const bounded=v=>typeof v==='string'&&v.length<=2000?v:null;
 return {scene:lines.join('\n\n'),context:{version:1,turn:w.turn,minute:w.minute,location:w.location,nature:bounded(lastNature),perception:bounded(lastPerception),observed:lastObservationLocation===w.location}};
}
export function renderContinuousScene(initialView,frames,options){
 return renderContextScene(initialView,frames,options).scene;
}
