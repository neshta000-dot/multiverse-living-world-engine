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
 return [first+' '+normalized,...lines].join('\n');
}
export function renderCleanScene(before,result,facts,wording){
 const lines=[result.view.location+' · '+result.view.time];
 // The confirmed visibility cue already conveys darkness: avoid restating
 // the same environmental condition, but retain the separate temperature.
 const darkCue=facts.some(r=>r.kind==='perception'&&r.id.endsWith('-perception')&&r.text.includes('В темноте различать детали окружения труднее.'));
 const atmosphere=sceneAtmosphere(result.view).filter(s=>!(darkCue&&s==='Сейчас тёмное время суток.')).map(s=>
  s==='Сейчас тёмное время суток.'?'Сейчас темно.':s==='Сейчас светлое время суток.'?'Сейчас светло.':s.replace(/^Температура воздуха: /u,'Температура воздуха — '));
 if(atmosphere.length)lines.push(atmosphere.join(' '));
 let env=[];
 const flush=()=>{if(env.length){lines.push(env.join(' '));env=[]}};
 for(let i=0;i<facts.length;i++){
  const r=facts[i],text=wording?.[i]??r.text,next=facts[i+1];
  if(environment(r)){env.push(text);continue}
  flush();
  if(r.kind==='dialogue'&&r.id.endsWith('-reply')&&next?.kind==='perception'&&next.id.endsWith('-nonverbal')&&next.refs.includes(r.id)){
   const joined=joinDialogue(text,wording?.[i+1]??next.text);
   if(joined){lines.push(joined);i++;continue}
  }
  lines.push(text);
 }
 flush();
 if(!facts.length&&result.state.simulation.minute>before.simulation.minute)lines.push('Прошло '+(result.state.simulation.minute-before.simulation.minute)+' мин. игрового времени.');
 const d=result.view.decision;
 if(d)lines.push(d.text,...d.options.map(o=>'• '+o.text),'Какое решение принимаешь?');
 else lines.push('Что делаешь дальше?');
 return lines.join('\n\n');
}
