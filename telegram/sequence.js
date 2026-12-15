// Execute explicit, bounded, synthetic-only sequences. All completed steps
// are committed in a single revision by server-save; no pending actions survive.
import {sequenceStep} from './intent.js';
import {simulateTurn} from './simulation.js';
import {sandboxAITurn,storyPhraseOptions} from './sandbox-ai.js';
import {sceneFacts} from './narrative.js';
import {renderCleanScene} from './story-render.js';
import {markCheckpoint} from './memory.js';
const prompt='Что делаешь дальше?';
const within=s=>s?.story_id==='synthetic-server-save'&&s.consentAt==='synthetic'&&s.confirmed===true&&s.storyStatus==='active';
export async function runTextSequence(initial,steps,{useAI=false,ai=null,stillActive=async()=>true}={}){
 if(!within(initial)||!Array.isArray(steps)||steps.length<2||steps.length>3||steps.some(s=>typeof s!=='string')||steps.join(' ').length>700)throw Error('Invalid synthetic sequence');
 let state=initial,view=simulateTurn(initial,{kind:'menu'}).view,reason='',completed=0;
 const scenes=[];
 for(let i=0;i<steps.length;i++){
  if(!await stillActive())return {cancelled:true};
  const input=sequenceStep(state,steps[i]);
  if(input.kind==='clarify'){reason=input.reason;break}
  // Never put an unvalidated action into the model path.
  try{simulateTurn(state,input,{npcVariant:0})}catch{reason='Действие недоступно в текущем состоянии.';break}
  const before=state;
  const result=useAI?await sandboxAITurn(before,input,ai,{clean:true}):simulateTurn(before,input,{npcVariant:0});
  if(!result.changed){reason='Действие не выполнено.';break}
  if(result.checkpointDue.length)result.state.memory=markCheckpoint(result.state.memory,result.checkpointDue);
  const facts=sceneFacts(before,result);
  const scene=result.scene??renderCleanScene(before,result,facts,facts.map(r=>storyPhraseOptions(r)[0]));
  scenes.push(scene.endsWith('\n\n'+prompt)?scene.slice(0,-(prompt.length+2)):scene);
  state=result.state;view=result.view;completed++;
  // Stop even if a following step supplies a choice. A failed journey or
  // conversation requires a fresh player message, never an implicit retry.
  if(view.decision||state.simulation.combat?.status==='active'||result.chainStop||input.kind==='talk'){
   if(i+1<steps.length)reason=view.decision?'Требуется отдельное решение игрока.':input.kind==='talk'?'Ответ собеседника требует нового действия игрока.':'Условия изменились; продолжи отдельным сообщением.';
   break;
  }
 }
 if(!completed)return {changed:false,state:initial,view,checkpointDue:[],scene:reason};
 const summary='Обработано шагов: '+completed+' из '+steps.length+'.'+(reason?' Остальные шаги не запланированы. '+reason:'');
 // Put the progress note before a pending choice, so that the final prompt
 // remains the engine decision. Earlier scenes have no generic prompt.
 const body=scenes.map((s,i)=>'Шаг '+(i+1)+'\n'+s).join('\n\n');
 const scene=summary+'\n\n'+body+(view.decision?'':'\n\n'+prompt);
 return {changed:true,state,view,checkpointDue:[],scene};
}
