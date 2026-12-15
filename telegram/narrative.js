// Test-only narrative bridge. The real Telegram player state never enters this module.
import {diagnosticFixture,simulateTurn} from './simulation.js';
import {memoryFor,records,publicMemory} from './memory.js';
import {NPC_LINES} from './dialogue.js';
import {requestAIJson} from './ai-json.js';

const key=r=>r.id+'@'+r.version;
const timeKey=t=>{const m=/^День (\d+) (\d\d):(\d\d)$/.exec(t||'');return m?Number(m[1])*1440+Number(m[2])*60+Number(m[3]):0};
export function sceneFacts(before,result){
 // Only use public memory and public view. No hidden records, NPC private context,
 // raw model output, profile facts, or previously narrated events enter the scene.
 const old=new Set(records(publicMemory(memoryFor(before))).map(key));
 const fresh=records(result.view.memory).filter(r=>r.visibility==='player'&&!old.has(key(r))&&r.kind!=='profile');
 fresh.sort((a,b)=>timeKey(a.game_time)-timeKey(b.game_time));
 return fresh.filter(r=>!r.id.endsWith('-words')&&(r.kind!=='time'||result.view.decision));
}
export function renderScene(before,result,wording=null){
 const fresh=sceneFacts(before,result);
 const lines=[result.view.location+' · '+result.view.time];
 for(const [i,r] of fresh.entries())lines.push(wording?.[i]??r.text);
 if(result.view.decision){
  const d=result.view.decision;
  lines.push(d.text,...d.options.map(o=>'• '+o.text),'Какое решение принимаешь?');
 }else lines.push('Что делаешь дальше?');
 return lines.join('\n\n');
}

// A bounded synthetic harness: the only caller uses the fixed test fixture below.
// The model selects audited action/utterance IDs; it never emits free-form speech.
async function narrativeTurn(state,input,ai){
 const dry=simulateTurn(state,input);
 let result=dry,source='not-used',reason;
 if(dry.changed&&input.kind==='talk'&&records(dry.view.memory).some(r=>r.id==='turn-'+dry.state.simulation.turn+'-reply')){
  const npc=state.simulation.npcs.find(n=>n.id===input.npc);
  const plan=dry.reactionPlan;
  const candidates=plan.options.flatMap(action=>NPC_LINES[action].map((line,variant)=>({id:action+':'+variant,action,variant,line})));
  const allowed=candidates.map(c=>c.id);
  let chosen=candidates.find(c=>c.action===plan.preferred);
  source='fallback';
  if(ai){
   try{
    const selected=await requestAIJson(ai,{
     system:'For this isolated fictional NPC test, select one listed reaction and its wording. Return only the candidate ID as JSON. No new facts or player actions.',
     user:JSON.stringify({situation:'A fictional visitor asks to talk.',temperament:npc.temperament,choices:candidates.map(({id,line})=>({id,line}))}),
     schema:{type:'object',properties:{candidate:{type:'string',enum:allowed}},required:['candidate'],additionalProperties:false},
     validate:o=>Object.keys(o).length===1&&Object.hasOwn(o,'candidate')&&allowed.includes(o.candidate)
    });
    chosen=candidates.find(c=>c.id===selected.candidate);source='ai';
   }catch(e){reason=e.reason||'service'}
  }else reason='binding';
  result=simulateTurn(state,input,{npcChoice:chosen.action,npcVariant:chosen.variant});
 }
 return {...result,scene:renderScene(state,result),narrativeSource:source,narrativeReason:reason};
}
export async function narrativeDiagnostics(ai){
 const s=diagnosticFixture();
 s.simulation.locations[0].name='Тестовая площадь';
 s.simulation.locations[1].name='Тестовый архив';
 s.simulation.events[0].text='PRIVATE_SYNTHETIC_SECRET';
 s.simulation.events[1].text='На площади прозвучал колокол.';
 s.simulation.events[2].text='У входа в архив нужно выбрать, ждать или вернуться.';
 s.simulation.events[2].options=[{id:'a',text:'Ждать'},{id:'b',text:'Вернуться'}];
 const talk=await narrativeTurn(s,{kind:'talk',npc:'n1',words:'Можно поговорить?'},ai);
 const interrupted=await narrativeTurn(talk.state,{kind:'move',destination:'b'},null);
 const reply=records(talk.state.memory).find(r=>r.id==='turn-1-reply');
 const second=interrupted.scene;
 const checks={
  dialogue:!!reply&&talk.scene.includes(reply.text)&&talk.scene.endsWith('Что делаешь дальше?')&&!talk.scene.includes('Слова игрока'),
  time:talk.view.time==='День 1 00:01'&&interrupted.view.time==='День 1 00:08',
  causality:second.includes('На площади прозвучал колокол.')&&interrupted.state.simulation.location==='a'&&!second.includes('Прибытие:'),
  privacy:!talk.scene.includes('PRIVATE_SYNTHETIC_SECRET')&&!second.includes('PRIVATE_SYNTHETIC_SECRET')&&records(interrupted.state.memory).some(r=>r.text==='PRIVATE_SYNTHETIC_SECRET'),
  choice:interrupted.state.simulation.pending==='e3'&&second.includes('• Ждать')&&second.includes('• Вернуться')&&second.endsWith('Какое решение принимаешь?'),
  continuity:!second.includes(reply?.text??'INVALID')&&interrupted.state.memory.significant_turns===2,
  isolated:s.memory.significant_turns===0&&s.simulation.minute===0&&s.simulation.pending===null
 };
 return {checks,scenes:[talk.scene,second],source:talk.narrativeSource,reason:talk.narrativeReason};
}
