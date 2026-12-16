import {validateWorldRules,worldPreview} from './worlds.js';
import {validateStorylines,materializeStorylines,applyStoryline,storylinePlan,completeStoryline,fulfillStorylines,discoverStorylines,storylinesPublic} from './storylines.js';
import {validateGeography,knownLocation,travelPlan,travelBlockedAt,materializeNature,applyNature,explore,geographyPublic} from './geography.js';
import {validatePolitics,materializePolitics,applyPolitics,canEnter,civicPlan,completeCivic,rewardCivicWork,politicsPublic} from './politics.js';
import {validateEconomy,economyPlan,completeEconomy,economyPublic,economyPartnerPresent,wearCombatEquipment} from './economy.js';
import {validateResearch} from './research.js';
import {validateDevelopment,developmentPlan,mentorAvailable,completeDevelopment,settleDevelopment,developmentPublic} from './progression.js';
import {validateCombat,opponentPresent,permittedActions,resolveCombat,canRecover,recoverCombat,combatPublic} from './combat.js';
import {validateSocial,advanceSocial} from './social.js';
import {validatePsychology,advancePsychology,psychologicalReaction,relationshipExperience,talkExperience,refreshGoal} from './psychology.js';
import {validateRoutines,materializeRoutines,applyRoutine} from './routines.js';
import {npcUtterance} from './dialogue.js';
import {initializePersonalities,validatePersonality,recordPersonality,personalityBias} from './personality.js';
import {bondInitiative} from './player-bonds.js';
import {applyEmotionalOutcome} from './emotional-memory.js';
import {conversationEnabled,conversationIntent,openCommitments,replaceCommitments,conversationResponse,commitmentEvents} from './conversation.js';
import {canPerceive,perceiveLocal,nonverbalCue} from './perception.js';
import {requestAIJson} from './ai-json.js';
// Internal turn coordinator. No production route creates active stories or invokes it on player data.
import {newMemory,memoryFor,records,recordKeys,recordTurn,setNpcKnowledge,npcContext,publicMemory} from './memory.js';
const clone=x=>structuredClone(x);
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,60}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const str=x=>typeof x==='string'&&x.trim()&&x.length<=1000;
const fail=msg=>{throw Error(msg)};
const axes=['trust','respect','sympathy','attachment','jealousy','fear','suspicion','dislike','closeness','loyalty'];
export function gameTime(minutes){
 if(!int(minutes,0,Number.MAX_SAFE_INTEGER))fail('Invalid clock');
 return 'День '+(Math.floor(minutes/1440)+1)+' '+String(Math.floor(minutes%1440/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function validate(s){
 if(s?.storyStatus!=='active'||!id(s.story_id)||!s.confirmed||!s.consentAt)fail('Story is not active');
 const w=s.simulation;
 if(!w||w.schema!==1||!int(w.minute,0,10000000)||!id(w.location)||!Array.isArray(w.locations)||!Array.isArray(w.routes)||!Array.isArray(w.events)||!Array.isArray(w.npcs)||!int(w.turn,0,1000000))fail('Invalid simulation');
 const locations=new Set(w.locations.map(x=>x.id)),npcs=new Set(w.npcs.map(x=>x.id));
 if(locations.size!==w.locations.length||npcs.size!==w.npcs.length||!locations.has(w.location)||w.locations.some(x=>!id(x.id)||!str(x.name)))fail('Invalid locations');
 if(w.routes.some(r=>!locations.has(r.from)||!locations.has(r.to)||!int(r.minutes,1,1440)))fail('Invalid routes');
 const validAxes=r=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>axes.includes(k)&&int(r[k],-100,100));
 for(const n of w.npcs){
  if(!id(n.id)||!locations.has(n.location)||!['reserved','outgoing','neutral'].includes(n.temperament)||!Array.isArray(n.goals)||n.goals.some(g=>!str(g))||!validAxes(n.relations)||Object.entries(n.connections||{}).some(([target,r])=>!npcs.has(target)||target===n.id||!validAxes(r)))fail('Invalid NPC');
 }
 if(new Set(w.events.map(e=>e.id)).size!==w.events.length)fail('Duplicate event');
 for(const e of w.events){
  if(!id(e.id)||!int(e.due,0,10000000)||!str(e.text)||!['player','hidden'].includes(e.visibility)||!['world','npc','decision'].includes(e.kind)||typeof e.done!=='boolean'||!Array.isArray(e.witnesses)||e.witnesses.some(n=>!npcs.has(n))||(!e.done&&e.due<w.minute)||e.kind==='decision'&&(e.visibility!=='player'||!Array.isArray(e.options)||e.options.length<2||new Set(e.options.map(o=>o.id)).size!==e.options.length||e.options.some(o=>!id(o.id)||!str(o.text))))fail('Invalid pending event');
 }
 for(const e of w.events){
  if(e.effect!==undefined){const f=e.effect;if(e.kind!=='npc'||!f||!npcs.has(f.from)||!npcs.has(f.to)||f.from===f.to||!axes.includes(f.axis)||!int(f.delta,-20,20))fail('Invalid relation effect')}
 }
 for(const n of w.npcs){validatePsychology(n);validatePersonality(n,w,memoryFor(s),conversationEnabled(s));}
 validateSocial(w);
 validateRoutines(w);
 validateResearch(w);
 validateEconomy(w);
 validateGeography(w);
 validateStorylines(w);
 validatePolitics(w);
 validateCombat(w);
 validateDevelopment(w);
 validateWorldRules(w);
 if(w.pending!==null&&!w.events.some(e=>e.id===w.pending&&e.kind==='decision'&&!e.done&&e.due===w.minute))fail('Invalid pending decision');
 if(memoryFor(s).pending_reconstruction||memoryFor(s).contradictions.length)fail('Memory requires reconciliation');
 if(memoryFor(s).working.phase==='active'&&memoryFor(s).working.game_time!==gameTime(w.minute))fail('Clock-memory conflict');
 return w;
}
function npcOptions(n){
 // Goal-directed candidates, not fabricated player words or feelings.
 const options=['observe'];
 if(n.goals.length)options.push('pursue_goal');
 if(n.temperament==='outgoing'||(n.relations.trust??0)>20)options.push('respond');
 else if(n.temperament==='reserved'||(n.relations.suspicion??0)>20)options.push('withdraw');
 else options.push('respond');
 return options;
}
export function npcPlan(n,m){
 const psychology=psychologicalReaction(n),options=psychology?.options??npcOptions(n);
 return {npcId:n.id,options,preferred:psychology?.preferred??(options.includes('withdraw')?'withdraw':options.includes('respond')?'respond':'observe'),known:npcContext(m,n.id).map(r=>r.id)};
}
// AI may select only from constrained candidates; no raw generated text becomes a fact.
export async function chooseNpcAction(ai,plan){
 if(!Array.isArray(plan.options)||!plan.options.includes(plan.preferred))fail('Invalid plan');
 try{
  const o=await requestAIJson(ai,{
   system:'Select one permitted fictional NPC action code. Return only the specified JSON object. Do not generate a story or other fields.',
   user:JSON.stringify({options:plan.options,preferred:plan.preferred}),
   schema:{type:'object',properties:{choice:{type:'string',enum:plan.options}},required:['choice'],additionalProperties:false},
   validate:o=>Object.keys(o).length===1&&Object.hasOwn(o,'choice')&&plan.options.includes(o.choice)
  });
  return {choice:o.choice,source:'ai'};
 }catch(e){return {choice:plan.preferred,source:'fallback',reason:e.reason||'service'}}
}
function makeRecord(id,text,visibility,kind,refs=[]){
 return {layer:visibility==='hidden'?'hidden_records':kind==='world'?'world_memory':'recent',record:{id,version:1,game_time:null,text,status:visibility==='hidden'?'confirmed':'observed',visibility,kind,refs}};
}
function publicView(s){
 const w=s.simulation;
 const e=w.events.find(e=>e.id===w.pending);
 return {time:gameTime(w.minute),location:w.locations.find(x=>x.id===w.location).name,decision:e?{text:e.text,options:e.options.map(o=>({id:o.id,text:o.text}))}:null,memory:publicMemory(memoryFor(s)),...(w.combat?{combat:combatPublic(w)}:{}),...(w.progression?{development:developmentPublic(w)}:{}),...(w.economy?{economy:economyPublic(w)}:{}),...(w.politics?{politics:politicsPublic(w)}:{}),...(w.geography?{geography:geographyPublic(w)}:{}),...(w.storylines?{storylines:storylinesPublic(w)}:{}),...(w.worldDefinition?{world:worldPreview(w.worldDefinition)}:{})};
}
export function simulateTurn(s,input,{npcChoice,npcVariant}={}){
 const src=validate(s);
 if(!input||typeof input!=='object')fail('Invalid action');
 if(['menu','status','pause'].includes(input.kind))return {state:clone(s),view:publicView(s),changed:false,checkpointDue:[]};
 if(src.pending&&input.kind!=='choose')return {state:clone(s),view:publicView(s),changed:false,checkpointDue:[]};
 if(src.combat?.status==='active'&&!['combat','choose'].includes(input.kind))fail('Combat requires explicit action');
 if(src.combat?.player.condition===0&&input.kind!=='choose')fail('Character incapacitated');
 const next=clone(s),w=next.simulation,m=memoryFor(next);
 const seq=w.turn+1,entries=[],witnesses=new Map(),milestones=[];
 let end=w.minute,move=null,weatherStop=false,talk=null,reactionPlan=null,combatAction=null,recovery=null,development=null,mentorLost=false,economic=null,partnerLost=false,civic=null,delegateLost=false,storyline=null,evidence=null;
 const start=w.minute;
 const conversations=conversationEnabled(next),obligationUpdates=new Map();
 if(conversations)initializePersonalities(w);
 const emit=(record,known=[])=>{entries.push(record);for(const npc of known){if(!witnesses.has(npc))witnesses.set(npc,[]);witnesses.get(npc).push(record.record.id)}};
 let growthIndex=0;
 const grow=(npc,kind,ref,at=w.minute)=>{
  if(!conversations||!npc)return;
  const r=recordPersonality(npc,kind,at,ref,'turn-'+seq+'-personality-'+(++growthIndex));
  if(r){refreshGoal(npc);emit({...makeRecord(r.id,r.text,'hidden','personality',r.refs),at},[npc.id]);if(r.milestone)milestones.push('NPC personal goal');}
 };
 const stopCombat=()=>{if(w.combat?.status==='active'&&!opponentPresent(w)){w.combat.status='interrupted';emit(makeRecord('turn-'+seq+'-combat-stop','Бой прерван: противник больше недоступен.','player','combat'));milestones.push('combat interrupted');}};
 if(input.kind==='choose'){
  const event=w.events.find(e=>e.id===w.pending),option=event?.options.find(o=>o.id===input.option);
  if(!option)fail('Choice needs clarification');
  event.done=true;w.pending=null;
  emit(makeRecord('turn-'+seq+'-choice','Выбрано: '+option.text,'player','decision'),event.witnesses);
  milestones.push('decision resolved');
 }else if(input.kind==='combat'){
  if(w.combat?.status!=='active'||!permittedActions(w.combat.player,w.combat.rules,{player:true}).includes(input.action))fail('Invalid combat action');
  combatAction=input.action;end+=1;
 }else if(input.kind==='storyline'){
  storyline=storylinePlan(w,input);end+=storyline.minutes;
 }else if(input.kind==='civic'){
  civic=civicPlan(w,input);end+=civic.minutes;
 }else if(input.kind==='economy'){
  economic=economyPlan(w,'player',input);end+=economic.minutes;
 }else if(input.kind==='develop'){
  development=developmentPlan(w,input);end+=development.minutes;
 }else if(input.kind==='recover'){
  if(!canRecover(w,input.mode)||!int(input.minutes,1,1440)||input.mode==='care'&&input.minutes!==5)fail('Invalid recovery action');
  recovery=input.mode;end+=input.minutes;
 }else if(input.kind==='wait'){
  if(!int(input.minutes,1,1440))fail('Clarify duration');
  end+=input.minutes;
  if(input.minutes>=60)milestones.push('time skip');
 }else if(input.kind==='explore'){if(!w.geography)fail('No geography');end+=5}
 else if(input.kind==='observe'){end+=1}
 else if(input.kind==='move'){
  const route=w.routes.find(r=>r.from===w.location&&r.to===input.destination);
  if(!route||!knownLocation(w,route.to))fail('No known route');
  if(!canEnter(w,w.location,route.to))fail('Access restricted');
  const plan=travelPlan(w,route,input.mode??'walk');
  if(!plan)fail('Route or transport unavailable');
  end+=plan.minutes;move=route;
  const blocked=travelBlockedAt(w,route,plan,start,end);
  if(blocked!==null){end=blocked;weatherStop=true;}
 }else if(input.kind==='talk'){
  talk=w.npcs.find(n=>n.id===input.npc&&n.location===w.location&&!n.transit);
  if(!talk||!str(input.words))fail('Clarify NPC or utterance');
  end+=1;
 }else fail('Unrecognized or ambiguous action');
 // NPC and world events proceed at explicit simulated minutes, never wall-clock time.
 materializeRoutines(w,end);
 materializePolitics(w,end);
 materializeNature(w,end);
 materializeStorylines(w,end);
 const due=w.events.filter(e=>!e.done&&e.due<=end).sort((a,b)=>a.due-b.due||Number(b.kind==='decision')-Number(a.kind==='decision')||a.id.localeCompare(b.id));
 let interrupted=false;
 for(const e of due){
  if(e.kind==='decision'){end=e.due;w.pending=e.id;interrupted=true;milestones.push('decision pending');break}
  advancePsychology(w,e.due,{dailyRest:conversations});advanceSocial(w,e.due);w.minute=e.due;e.done=true;
  if(e.storyline!==undefined){
   const outcome=applyStoryline(w,e,{playerStationary:!move});
   if(outcome){emit(makeRecord('event-'+e.id,outcome.text,outcome.visibility,'world'),outcome.witnesses);milestones.push('storyline event');}
   continue;
  }
  if(e.nature!==undefined){
   const outcome=applyNature(w,e,{playerStationary:!move});
   if(outcome)emit(makeRecord('event-'+e.id,outcome.text,outcome.visibility,'world'),outcome.witnesses);
   continue;
  }
  if(e.political){
   const outcome=applyPolitics(w,e,{playerStationary:!move});
   if(outcome){emit(makeRecord('event-'+e.id,outcome.text,outcome.visibility,'world'),outcome.witnesses);milestones.push('political event');}
   continue;
  }
  if(e.routine){
   const actor=w.npcs.find(n=>n.id===e.routine.npc);
   const researchBefore=actor?.research?JSON.stringify([actor.research.control,actor.research.known,actor.research.created]):null;
   const outcome=applyRoutine(w,e,{playerStationary:!move});
   if(outcome){emit(makeRecord('event-'+e.id,outcome.text,outcome.visibility,'npc'),outcome.witnesses);if(outcome.significant)milestones.push(e.routine.kind.startsWith('economy')?'economic event':e.routine.kind.startsWith('research')?'character development':'significant social event');}
   if(conversations&&outcome&&actor){
    const slot=e.routine,ref='event-'+e.id;
    if(slot.kind==='activity'&&outcome.activityGoal&&actor.psychology?.goals.some(g=>g.id===outcome.activityGoal&&g.mode==='work'))grow(actor,'practice',ref);
    if(slot.kind==='researchFinish'&&researchBefore!==null&&researchBefore!==JSON.stringify([actor.research.control,actor.research.known,actor.research.created]))grow(actor,'practice',ref);
    if(slot.kind==='economyFinish'&&outcome.significant)grow(actor,'practice',ref);
    if(slot.kind==='meet'&&slot.socialKind==='cooperate')for(const id of outcome.witnesses)grow(w.npcs.find(n=>n.id===id),'cooperation',ref);
    if(slot.kind==='meet'&&slot.socialKind==='betray')grow(w.npcs.find(n=>n.id===slot.other),'breach',ref);
    if(slot.kind==='meet'&&slot.socialKind==='reconcile')grow(actor,'repaired',ref);
   }
   if(development&&!mentorAvailable(w,development))mentorLost=true;
   if(civic&&!w.npcs.some(n=>n.id===civic.leader&&n.location===w.location&&!n.transit))delegateLost=true;
   if(economic&&!economyPartnerPresent(w,economic,'player'))partnerLost=true;
   stopCombat();continue;
  }
  if(e.effect){const f=e.effect,n=w.npcs.find(n=>n.id===f.from);n.connections??={};n.connections[f.to]??={};const relation=n.connections[f.to];const old=relation[f.axis]??0;relation[f.axis]=Math.max(-100,Math.min(100,old+f.delta));relationshipExperience(n,f.axis,relation[f.axis]-old);}
  emit(makeRecord('event-'+e.id,e.text,e.visibility,e.kind),e.witnesses);
 }
 advancePsychology(w,end,{dailyRest:conversations});advanceSocial(w,end);w.minute=end;
 stopCombat();
 if(!interrupted&&combatAction&&w.combat?.status==='active'){
  const conditionBefore=w.combat.player.condition;
  const result=resolveCombat(w,combatAction);emit(makeRecord('turn-'+seq+'-combat',result.text,'player','combat'),[w.combat.opponentId]);
  if(result.significant)milestones.push('significant combat event');
  for(const [i,t] of wearCombatEquipment(w,combatAction,w.combat.player.condition<conditionBefore).entries())emit(makeRecord('turn-'+seq+'-wear-'+i,t,'player','economy'));
 }
 const formEnded=settleDevelopment(w);
 if(formEnded){emit(makeRecord('turn-'+seq+'-form-ended',formEnded,'player','development'));milestones.push('transformation ended');}
 if(economic){
  const result=!interrupted&&!partnerLost?completeEconomy(w,'player',economic):null;
  emit(makeRecord('turn-'+seq+'-economy',result?result.text:'Хозяйственное действие прервано или условия изменились; операция не выполнена.','player','economy'),result?.witnesses??[]);
  if(result){milestones.push('economic event');
   if(economic.input.mode==='work'){
    evidence={kind:'work',location:w.location,job:economic.input.id,ref:'turn-'+seq+'-economy'};
    const reputation=rewardCivicWork(w,result.witnesses);
    if(reputation)emit(makeRecord('turn-'+seq+'-reputation',reputation,'player','politics'),result.witnesses);
   }
  }
 }
 if(civic){
  const text=!interrupted&&!delegateLost?completeCivic(w,civic):null;
  emit(makeRecord('turn-'+seq+'-civic',text??'Обращение прервано или условия изменились.','player','politics'),text?[civic.leader]:[]);
  if(text)milestones.push('civic event');
 }
 if(development){
  const completed=!interrupted&&!mentorLost&&mentorAvailable(w,development);
  const description=completed?completeDevelopment(w,development):'Обучение или изменение прервано; результат не получен, ресурсы занятия не потрачены.';
  emit(makeRecord('turn-'+seq+'-development',description,'player','development'));
  if(completed&&development.mode!=='practice')milestones.push('character development');
 }
 if(recovery&&end>start&&(!interrupted||recovery==='rest')){
  const text=recoverCombat(w,recovery,end-start);emit(makeRecord('turn-'+seq+'-recovery',interrupted?'Отдых прерван; учтено только прошедшее время.':text,'player','combat'));
 }
 if(!interrupted&&move){
  if(weatherStop)emit(makeRecord('turn-'+seq+'-weather-stop','Путь прерван изменением погоды. Местоположение не изменилось.','player','location'));
  else if(!canEnter(w,w.location,move.to))emit(makeRecord('turn-'+seq+'-border','Въезд недоступен: условия доступа изменились. Местоположение не изменилось.','player','politics'));
  else{w.location=move.to;evidence={kind:'visit',location:w.location,ref:'turn-'+seq+'-move'};emit(makeRecord('turn-'+seq+'-move','Прибытие: '+w.locations.find(x=>x.id===move.to).name,'player','location'));}
 }
 if(!interrupted&&input.kind==='explore'){
  const found=explore(w);emit(makeRecord('turn-'+seq+'-explore',found.length?'Обнаружены пути: '+found.join(', ')+'.':'Новых путей не обнаружено.','player','location'));if(found.length)milestones.push('geography discovery');
 }
 if(!interrupted&&input.kind==='observe'&&w.storylines){
  evidence={kind:'observe',location:w.location,ref:'turn-'+seq+'-observation'};emit(makeRecord(evidence.ref,'Осмотр местности завершён.','player','location'));
 }
 if(!interrupted&&input.kind==='observe'&&w.geography){
  const geo=geographyPublic(w);emit(makeRecord('turn-'+seq+'-nature','Погода: '+geo.weather.name+'. Местность: '+geo.terrain+'.','player','world'));
 }
 // Sensory observations are canonical records only from completed local
 // observations or arrivals. No additional clock ticks, player action or AI.
 if(canPerceive(next)&&!interrupted&&(input.kind==='observe'||evidence?.kind==='visit')){
  const cues=perceiveLocal(w);
  if(cues.length)emit(makeRecord('turn-'+seq+'-perception',cues.join(' '),'player','perception',evidence?[evidence.ref]:[]));
 }
 if(!interrupted&&talk&&(talk.transit||talk.location!==w.location)){
  emit(makeRecord('turn-'+seq+'-unavailable','Собеседник больше недоступен. Обращение не состоялось.','player','dialogue'));
  talk=null;
 }
 if(!interrupted&&talk){
  const plan=npcPlan(talk,m);
  // Outgoing characters may make time for a concrete request without
  // abandoning their current job. Stress/exhaustion prohibitions still win.
  if(conversations&&conversationIntent(input.words)&&talk.temperament==='outgoing'&&plan.options.includes('respond')&&(talk.psychology?.fatigue??0)<700&&(talk.relations.trust??0)>=-20&&(talk.relations.suspicion??0)<35)plan.preferred='respond';
  if(conversations&&conversationIntent(input.words)?.kind.startsWith('personality_')&&plan.options.includes('respond')&&(talk.psychology?.fatigue??0)<700&&(talk.relations.trust??0)>=0&&(talk.relations.suspicion??0)<35&&personalityBias(talk).openness>=-12)plan.preferred='respond';
  const choice=npcChoice===undefined?plan.preferred:npcChoice;reactionPlan=plan;
  if(!plan.options.includes(choice))fail('Invalid NPC choice');
  const messages={respond:'NPC выслушал обращение.',withdraw:'NPC прекратил общение.',observe:'NPC наблюдает.',pursue_goal:'NPC занят собственной целью.'};
  emit(makeRecord('turn-'+seq+'-words','Слова игрока: '+input.words,'player','dialogue'),[talk.id]);
  const baseLine=npcVariant===undefined?'':npcUtterance(choice,npcVariant);
  const contextual=conversations?conversationResponse(m,w,talk,choice,plan.preferred,input.words,seq,gameTime):null;
  const line=contextual?.line??baseLine;
  const named=typeof talk.name==='string'&&talk.name.trim()&&talk.name.length<=80;
  const observed=named?talk.name+': '+({respond:'слушает обращение.',withdraw:'прекращает общение.',observe:'наблюдает.',pursue_goal:'продолжает свои дела.'})[choice]:messages[choice];
  emit(makeRecord('turn-'+seq+'-reply',observed+(line?'\n'+line:''),'player','dialogue',['turn-'+seq+'-words']),[talk.id]);
  if(canPerceive(next)){
   const cue=nonverbalCue(w,talk,choice,!!line);
   if(cue)emit(makeRecord('turn-'+seq+'-nonverbal',cue,'player','perception',['turn-'+seq+'-reply']),[talk.id]);
  }
  if(contextual?.record){
   const r=contextual.record;emit(makeRecord(r.id,r.text,'player','agreement',r.refs),[talk.id]);
   obligationUpdates.set(talk.id,contextual.items);milestones.push('dialogue agreement');
  }
  if(contextual?.outcome){
   const refs=contextual.record?[contextual.record.id]:['turn-'+seq+'-reply',...contextual.emotionRefs];
   const r=applyEmotionalOutcome(m,w,talk,contextual.outcome,seq,refs);
   emit(makeRecord(r.id,r.text,'hidden','emotion',r.refs),[talk.id]);
   const kind=r.id.endsWith('-fulfilled')?'kept':r.id.endsWith('-broken')?'breach':r.id.endsWith('-reconciled')?'repaired':null;
   if(kind)grow(talk,kind,r.id);
   milestones.push('NPC emotional memory');
  }
  if(contextual?.bond){
   const r=contextual.bond;emit(makeRecord(r.id,r.text,'hidden','bond',r.refs),[talk.id]);milestones.push('NPC relationship');
  }
  // No automatic affection: only cautious independent reactions to an actual interaction.
  if(choice==='withdraw'&&!talk.psychology)talk.relations.suspicion=Math.min(100,(talk.relations.suspicion??0)+1);
  talkExperience(talk,choice);
 }
 if(storyline){
  const r=!interrupted?completeStoryline(w,storyline):null;
  emit(makeRecord('turn-'+seq+'-storyline',r?.text??'Действие с заданием прервано или возможность закрылась.','player','storyline'),r?.witnesses??[]);
  if(r)milestones.push('storyline decision');
 }
 for(const r of fulfillStorylines(w,evidence)){
  emit(makeRecord('turn-'+seq+'-quest-'+r.id,r.text,'player','storyline',[evidence.ref]),r.witnesses);milestones.push('quest completed');
 }
 if(!interrupted&&(input.kind==='observe'||evidence?.kind==='visit'||input.kind==='talk'&&talk))for(const r of discoverStorylines(w)){
  emit(makeRecord('turn-'+seq+'-discover-'+r.id,r.text,'player','storyline'),r.witnesses);
 }
 // Arrival or observation can reveal previously delivered local news, but never a secret council.
 if(w.politics&&!interrupted&&(move||input.kind==='observe')){
  const known=recordKeys(m).filter(r=>r.visibility==='player').map(r=>r.id);
  for(const b of w.politics.bulletins.filter(b=>b.location===w.location)){
   const bid='bulletin-'+b.id;
   if(!known.includes(bid)&&!known.includes('event-'+b.id)&&!entries.some(x=>x.record.id==='event-'+b.id&&x.record.visibility==='player'))emit(makeRecord(bid,b.text,'player','world'));
  }
 }
 if(conversations){
  let index=0,initiated=false;
  for(const npc of w.npcs){
   const items=obligationUpdates.get(npc.id)??openCommitments(m,npc);
   const result=commitmentEvents(m,w,npc,items,gameTime,{initiative:!initiated&&!interrupted&&!talk&&w.combat?.status!=='active'&&['wait','observe','move'].includes(input.kind)&&(npcPlan(npc,m).preferred==='respond'||npc.temperament==='outgoing'&&npcPlan(npc,m).options.includes('respond')&&(npc.psychology?.fatigue??0)<700)});
   for(const r of result.events){
    emit(makeRecord('turn-'+seq+'-commitment-'+(++index),r.text,'player',r.kind,r.refs),[npc.id]);
    if(r.kind==='initiative')initiated=true;
    else milestones.push('dialogue agreement expired');
   }
   if(result.events.length)obligationUpdates.set(npc.id,result.items);
   if(!initiated&&!interrupted&&!talk&&!w.pending&&w.combat?.status!=='active'&&['wait','observe','move'].includes(input.kind)&&npcPlan(npc,m).options.includes('respond')){
    const proposal=bondInitiative(m,w,npc,seq);
    if(proposal){
     emit(makeRecord(proposal.id,proposal.text,'player','initiative'),[npc.id]);
     emit(makeRecord(proposal.bond.id,proposal.bond.text,'hidden','bond',proposal.bond.refs),[npc.id]);
     initiated=true;milestones.push('NPC relationship initiative');
    }
   }
  }
 }
 if(!entries.length||input.kind==='wait'||input.kind==='observe'||interrupted){
  emit(makeRecord('turn-'+seq+'-time',interrupted?'Продвижение времени остановлено перед решением.':'Время продвинулось до '+gameTime(end)+'.','player','time'));
 }
 // Keep per-event timestamps: recordTurn uses a common turn end, so append events one by one
 // via recordTurn with significant=false and count only the final significant entry.
 let mem=m;
 for(let i=0;i<entries.length;i++){
  const item=entries[i],event=item.record.id.startsWith('event-')?w.events.find(e=>'event-'+e.id===item.record.id):null;
  const result=recordTurn({...next,memory:mem},[item],{gameTime:gameTime(item.at??event?.due??end),significant:i===entries.length-1,milestones});
  mem=result.memory;
 }
 for(const [npc,ids] of witnesses){
  const prior=Object.hasOwn(mem.npc_memory,npc)?mem.npc_memory[npc]:{known_record_ids:[],obligations:[]};
  mem=setNpcKnowledge(mem,npc,[...prior.known_record_ids,...ids],gameTime(end),obligationUpdates.has(npc)?replaceCommitments(m,w.npcs.find(n=>n.id===npc),obligationUpdates.get(npc)):prior.obligations);
 }
 mem.working={...mem.working,game_time:gameTime(end),phase:'active',scene_id:w.location};
 next.memory=mem;w.turn=seq;
 const checkpointDue=[...new Set([...milestones,...(mem.significant_turns-mem.last_checkpoint_turn>=12?['12 significant turns']:[])])];
 validate(next);
 // A requested checkpoint is not marked complete; persistence/export must actually create it.
 return {state:next,view:publicView(next),changed:true,checkpointDue,reactionPlan,chainStop:interrupted||!!move&&w.location!==move.to||input.kind==='talk'&&!talk};
}
// Future coordinator bridge. A dry run validates the action and detects interruption
// before any model call. The model cannot alter state; only an allowed NPC choice is used.
export async function coordinateTurn(s,input,ai){
 const dry=simulateTurn(s,input);
 if(!dry.changed||input.kind!=='talk'||!dry.state.memory.recent.some(r=>r.id==='turn-'+dry.state.simulation.turn+'-reply'))return {...dry,aiSource:'not-used'};
 const picked=await chooseNpcAction(ai,dry.reactionPlan);
 return {...simulateTurn(s,input,{npcChoice:picked.choice}),aiSource:picked.source,aiReason:picked.reason};
}
// Completely synthetic fixture; never saved to a player row.
export function diagnosticFixture(){
 return {storyStatus:'active',story_id:'synthetic',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:{schema:1,minute:0,turn:0,location:'a',pending:null,locations:[{id:'a',name:'Тест A'},{id:'b',name:'Тест B'}],routes:[{from:'a',to:'b',minutes:10}],npcs:[{id:'n1',location:'a',temperament:'reserved',goals:['synthetic'],relations:{trust:0}},{id:'n2',location:'b',temperament:'outgoing',goals:[],relations:{}}],events:[{id:'e1',due:3,text:'Тестовое скрытое событие',visibility:'hidden',kind:'npc',done:false,witnesses:['n2'],effect:{from:'n2',to:'n1',axis:'trust',delta:3}},{id:'e2',due:5,text:'Тестовое открытое событие',visibility:'player',kind:'world',done:false,witnesses:['n1']},{id:'e3',due:8,text:'Тестовая остановка',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'Вариант A'},{id:'b',text:'Вариант B'}]}]}};
}
export function runDiagnostics(){
 const s=diagnosticFixture(),menu=simulateTurn(s,{kind:'menu'}),r=simulateTurn(s,{kind:'move',destination:'b'}),choice=simulateTurn(r.state,{kind:'choose',option:'a'}),talk=simulateTurn(s,{kind:'talk',npc:'n1',words:'test'});
 return {
  clock:menu.state.simulation.minute===0&&r.state.simulation.minute===8,
  world:records(r.state.memory).some(x=>x.id==='event-e1')&&records(r.state.memory).some(x=>x.id==='event-e2'),
  decisions:r.state.simulation.location==='a'&&r.view.decision?.options.length===2&&choice.state.simulation.pending===null,
  privacy:!JSON.stringify(r.view).includes('Тестовое скрытое событие')&&npcContext(r.state.memory,'n2').some(x=>x.id==='event-e1')&&!npcContext(r.state.memory,'n1').some(x=>x.id==='event-e1'),
  npc:talk.state.simulation.npcs[0].relations.suspicion===1&&talk.state.simulation.npcs[0].relations.trust===0&&r.state.simulation.npcs[1].connections.n1.trust===3&&!r.state.simulation.npcs[0].connections,
  memory:r.state.memory.significant_turns===1&&r.checkpointDue.includes('decision pending')&&r.state.memory.checkpoints.length===0,
  isolated:s.simulation.minute===0&&s.memory.recent.length===0
 };
}
