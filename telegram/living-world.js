// Only a fixed synthetic test invokes autonomous schedules through Telegram.
import {diagnosticFixture,simulateTurn} from './simulation.js';
import {records,npcContext} from './memory.js';
export function livingFixture(){
 const s=diagnosticFixture(),w=s.simulation;
 w.locations[0].name='Площадь';w.locations[1].name='Мастерская';
 w.routes.push({from:'b',to:'a',minutes:10});
 w.npcs[0].name='Мира';w.npcs[0].goals=['craft'];w.npcs[1].name='Лев';
 w.events=[{id:'choice',due:8,text:'Нужно принять решение, продолжить ожидание или остановиться.',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'wait',text:'Продолжить ожидание'},{id:'stop',text:'Остановиться'}]}];
 w.routines=[
  {id:'leave',at:2,kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrive'},
  {id:'arrive',at:12,kind:'arrive',npc:'n1',departure:'leave'},
  {id:'work',at:13,kind:'activity',npc:'n1',location:'b',activity:'работает над заказом',goal:'craft',requires:'arrive'},
  {id:'meet',at:14,kind:'meet',npc:'n1',other:'n2',location:'b',axis:'trust',delta:2,requires:'work'},
  {id:'return',at:20,kind:'depart',npc:'n1',from:'b',to:'a',arrival:'home'},
  {id:'home',at:30,kind:'arrive',npc:'n1',departure:'return'}
 ];
 return s;
}
export function livingDiagnostics(){
 const s=livingFixture(),menu=simulateTurn(s,{kind:'menu'}),stop=simulateTurn(s,{kind:'wait',minutes:40});
 const stalled=simulateTurn(stop.state,{kind:'wait',minutes:5});
 const selected=simulateTurn(stop.state,{kind:'choose',option:'wait'});
 const worked=simulateTurn(selected.state,{kind:'wait',minutes:6});
 const back=simulateTurn(worked.state,{kind:'wait',minutes:16});
 const next=simulateTurn(back.state,{kind:'wait',minutes:1440});
 const n=state=>state.simulation.npcs[0],all=records(back.state.memory),visible=JSON.stringify(back.view),worldEvent=id=>all.find(r=>r.id==='event-routine-0-'+id);
 const checks={
  clock:menu.state.simulation.minute===0&&menu.state.simulation.events.length===1&&!menu.changed,
  transit:stop.state.simulation.minute===8&&n(stop.state).transit?.at===12&&n(stop.state).location==='a'&&n(worked.state).location==='b',
  decision:stop.state.simulation.pending==='choice'&&!stalled.changed&&stalled.state.simulation.minute===8&&selected.state.simulation.pending===null,
  goals:n(worked.state).goalProgress?.craft===1&&worldEvent('work')?.game_time==='День 1 00:13',
  relations:n(worked.state).connections?.n2?.trust===2&&!worked.state.simulation.npcs[1].connections,
  privacy:worldEvent('meet')?.visibility==='hidden'&&!visible.includes('работает над заказом')&&!visible.includes('Мира и Лев встретились')&&npcContext(back.state.memory,'n2').some(r=>r.id==='event-routine-0-meet')&&!npcContext(back.state.memory,'n2').some(r=>r.id==='event-routine-0-work'),
  recurrence:n(back.state).location==='a'&&!n(back.state).transit&&n(next.state).goalProgress?.craft===2&&n(next.state).connections.n2.trust===4&&new Set(records(next.state.memory).map(r=>r.id)).size===records(next.state.memory).length,
  isolation:s.simulation.minute===0&&s.simulation.events.length===1&&s.memory.significant_turns===0&&!n(s).goalProgress
 };
 return {checks,publicExample:all.filter(r=>r.visibility==='player'&&r.id.startsWith('event-routine-')).map(r=>r.game_time+' · '+r.text)};
}
