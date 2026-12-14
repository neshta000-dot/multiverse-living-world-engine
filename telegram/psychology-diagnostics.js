// Artificial characters only. No player records, no Workers AI call.
import {livingFixture} from './living-world.js';
import {simulateTurn,npcPlan} from './simulation.js';
import {refreshGoal} from './psychology.js';
import {records,npcContext} from './memory.js';
export function psychologyFixture(){
 const s=livingFixture(),w=s.simulation,[a,b]=w.npcs;
 a.goals=['craft','rest','social'];b.goals=['social'];
 a.psychology={fatigue:690,socialNeed:100,stress:100,sociability:20,persistence:95,caution:50,
  goals:[{id:'craft',mode:'work',base:1000},{id:'rest',mode:'rest',base:0},{id:'social',mode:'social',base:0}],activeGoal:'rest'};
 b.psychology={fatigue:100,socialNeed:800,stress:10,sociability:90,persistence:20,caution:10,
  goals:[{id:'social',mode:'social',base:100}],activeGoal:'social'};
 refreshGoal(a);refreshGoal(b);
 const work=w.routines.find(r=>r.id==='work');
 work.alternatives=[{goal:'rest',activity:'отдыхает'}];
 // A second locally available opportunity follows the completed rest.
 w.routines.push({id:'second',at:16,kind:'activity',npc:'n1',location:'b',activity:'работает над заказом',goal:'craft',requires:'work',alternatives:[{goal:'rest',activity:'отдыхает'}]});
 return s;
}
export function psychologyDiagnostics(){
 const s=psychologyFixture(),original=JSON.stringify(s),npc=(r,i=0)=>r.state.simulation.npcs[i],p=(r,i=0)=>npc(r,i).psychology;
 const menu=simulateTurn(s,{kind:'menu'}),stopped=simulateTurn(s,{kind:'wait',minutes:40}),paused=simulateTurn(stopped.state,{kind:'wait',minutes:60});
 const choice=simulateTurn(stopped.state,{kind:'choose',option:'wait'}),at13=simulateTurn(choice.state,{kind:'wait',minutes:5}),at16=simulateTurn(at13.state,{kind:'wait',minutes:3});
 const at16single=simulateTurn(choice.state,{kind:'wait',minutes:8}),at14=simulateTurn(at13.state,{kind:'wait',minutes:1});
 const beforeTalk=simulateTurn(s,{kind:'talk',npc:'n1',words:'Можно поговорить?'});
 const afterReturn=simulateTurn(at16.state,{kind:'wait',minutes:14});
 const afterTalk=simulateTurn(afterReturn.state,{kind:'talk',npc:'n1',words:'Можно поговорить?'});
 const secret=records(at16.state.memory).find(r=>r.id==='event-routine-0-work');
 const checks={
  individual:npcPlan(s.simulation.npcs[0],s.memory).preferred!==npcPlan(s.simulation.npcs[1],s.memory).preferred,
  needs:p(stopped).fatigue===704&&p(stopped).socialNeed===108&&p(stopped,1).fatigue===108,
  motivation:npc(at13).activity==='отдыхает'&&npc(at13).goalProgress.rest===1&&p(at13).activeGoal==='craft'&&npc(at16).activity==='работает над заказом'&&npc(at16).goalProgress.craft===1,
  experience:p(at13).stress===20&&p(at14).stress===10&&p(at16).stress===0&&p(at16).caution===49&&p(at16,1).caution===10&&npc(at16).connections.n2.trust===2&&p(at16).socialNeed===2&&p(at16,1).socialNeed===696,
  reaction:beforeTalk.reactionPlan.preferred==='observe'&&afterTalk.reactionPlan.preferred==='pursue_goal',
  chronology:JSON.stringify(p(at16))===JSON.stringify(p(at16single))&&JSON.stringify(p(at16,1))===JSON.stringify(p(at16single,1)),
  pause:JSON.stringify(menu.state)===original&&!paused.changed&&JSON.stringify(paused.state)===JSON.stringify(stopped.state)&&JSON.stringify(p(choice))===JSON.stringify(p(stopped)),
  privacy:secret?.visibility==='hidden'&&!JSON.stringify(at16.view).includes('отдыхает')&&!JSON.stringify(at16.view).includes('psychology')&&!JSON.stringify(at16.view).includes('activeGoal')&&npcContext(at16.state.memory,'n1').some(r=>r.id===secret.id)&&!npcContext(at16.state.memory,'n2').some(r=>r.id===secret.id),
  isolation:JSON.stringify(s)===original&&s.memory.significant_turns===0
 };
 return {checks};
}
