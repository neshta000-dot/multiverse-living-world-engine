// Explicit sensory rules for the generated training worlds. They do not
// infer private mental states, reveal hidden encounters or grant abilities.
import {geographyPublic} from './geography.js';
import {developmentPublic} from './progression.js';
export function canPerceive(state){
 return state?.story_id==='synthetic-server-save'&&state.consentAt==='synthetic'&&state.confirmed===true&&state.storyStatus==='active'&&!!state.simulation?.geography;
}
function conditions(w){
 const g=geographyPublic(w),weather=g.weather.name;
 const detail=(developmentPublic(w)?.attributes.reaction??w.combat?.player.reaction??30)>=34 &&
  (w.combat?.player.stamina??100)>=25 && (w.combat?.player.condition??100)>30;
 const clearSight=g.calendar.daylight&&!['Туман','Буря'].includes(weather);
 return {g,weather,detail,clearSight};
}
// Only current locality and public observable species enter this view. Weather
// effects are authored fictional rules, not real-world physiological claims.
export function perceiveLocal(w){
 if(!w.geography)return [];
 const {g,weather,detail,clearSight}=conditions(w),out=[];
 if(!g.calendar.daylight)out.push('В темноте различать детали окружения труднее.');
 else if(!clearSight)out.push('Видимость ограничена погодой.');
 else if(g.kind==='city'||g.kind==='village')out.push('При дневном свете различимы постройки поселения.');
 else if(g.terrain==='Лесная долина')out.push('При дневном свете различимы очертания лесной долины.');
 if(weather==='Дождь')out.push('Слышен шум дождя.');
 if(weather==='Буря')out.push('Слышен шум бури.');
 if(weather==='Снег')out.push('Идёт снег.');
 if(g.terrain==='Берег'&&weather!=='Буря')out.push('У берега слышен плеск воды.');
 if(weather==='Дождь'&&g.terrain==='Лесная долина')out.push('В воздухе запах влажной земли.');
 if(clearSight){
  const flora=g.nature.filter(n=>n.kind==='flora').map(n=>n.name).slice(0,2);
  const fauna=g.nature.filter(n=>n.kind==='fauna').map(n=>n.name).slice(0,2);
  if(flora.length)out.push('Заметна местная растительность: '+flora.join(', ')+'.');
  // A higher actually developed reaction attribute permits a finer detail,
  // never additional hidden species or an ability not owned by the actor.
  if(detail&&fauna.length)out.push('Среди видимых деталей удалось различить: '+fauna.join(', ')+'.');
 }
 return out;
}
export function nonverbalCue(w,npc,action,hasLine){
 if(!w.geography||npc.location!==w.location||npc.transit)return null;
 const {clearSight}=conditions(w),name=npc.name;
 if(typeof name!=='string'||!name.trim())return null;
 const parts=[];
 // One authored observable gesture consistent with the selected reaction.
 if(clearSight){
  const gesture={respond:npc.temperament==='outgoing'?'поворачивается к собеседнику и слегка кивает.':'поворачивается к собеседнику.',withdraw:'отводит взгляд.',observe:'смотрит в сторону собеседника.',pursue_goal:'возвращает внимание к своему занятию.'}[action];
  if(gesture)parts.push(name+': '+gesture);
 }
 // Speech tone is audible even in darkness; no speech means no tone.
 if(hasLine){
  const tone=action==='withdraw'?'коротко и сдержанно':action==='pursue_goal'?'кратко':npc.temperament==='outgoing'?'разговорным тоном':npc.temperament==='reserved'?'сдержанным тоном':'ровным тоном';
  parts.push(name+' произносит реплику '+tone+'.');
 }
 return parts.length?parts.join(' '):null;
}
