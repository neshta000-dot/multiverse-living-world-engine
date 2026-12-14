// Isolated adult fictional characters, never passed to AI or player storage.
import {diagnosticFixture,simulateTurn} from './simulation.js';
import {records,npcContext} from './memory.js';
import {newSocial,bondKind} from './social.js';
export function socialFixture(){
 const s=diagnosticFixture(),w=s.simulation,[a,b]=w.npcs;
 w.locations[0].name='Площадь';w.locations[1].name='Мастерская';
 a.name='Мира';b.name='Лев';a.location=b.location='b';
 const c={id:'n3',name:'Саша',location:'b',temperament:'neutral',goals:[],relations:{}};
 w.npcs.push(c);
 a.social=newSocial(28,['n2']);b.social=newSocial(30,['n1']);c.social=newSocial(26,['n1']);
 const tie=(attraction)=>({attraction,grievance:0,apology:false,boundary:'open',partnered:false});
 a.social.ties.n2=tie(24);b.social.ties.n1=tie(24);c.social.ties.n1=tie(60);
 a.connections={n2:{trust:15,sympathy:12}};b.connections={n1:{trust:15,sympathy:12}};c.connections={n1:{trust:50,sympathy:50}};
 w.events=[{id:'choice',due:8,text:'Нужно принять решение.',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'wait',text:'Ждать'},{id:'stop',text:'Остановиться'}]}];
 const meet=(id,at,npc,other,socialKind)=>({id,at,kind:'meet',npc,other,location:'b',socialKind});
 w.routines=[
  ...[2,3,4,5].map(i=>meet('help'+i,i,'n1','n2','cooperate')),
  meet('rival',6,'n3','n1','rivalry'),meet('one-sided',7,'n3','n1','romance_offer'),
  meet('retry',9,'n3','n1','romance_offer'),meet('mutual',10,'n1','n2','romance_offer'),
  meet('conflict',11,'n2','n1','conflict'),meet('betray',12,'n2','n1','betray'),
  meet('apology',13,'n2','n1','apologize'),meet('early',14,'n1','n2','reconcile'),
  ...Array.from({length:9},(_,i)=>meet('repair'+i,15+i,'n2','n1','cooperate')),
  meet('forgive',24,'n1','n2','reconcile'),meet('end',25,'n1','n2','romance_end'),
  meet('retry-ended',26,'n2','n1','romance_offer'),meet('reopen',27,'n1','n2','reopen'),
  meet('retry-closed',28,'n1','n2','romance_offer')
 ];
 return s;
}
export function socialDiagnostics(){
 const s=socialFixture(),original=JSON.stringify(s),n=(r,i=0)=>r.state.simulation.npcs[i],tie=(r,i,j)=>n(r,i).social.ties['n'+(j+1)];
 const outcome=(r,id)=>r.state.simulation.events.find(e=>e.id==='routine-0-'+id)?.routineOutcome;
 const menu=simulateTurn(s,{kind:'menu'}),stopped=simulateTurn(s,{kind:'wait',minutes:40}),paused=simulateTurn(stopped.state,{kind:'wait',minutes:10});
 const choose=simulateTurn(stopped.state,{kind:'choose',option:'wait'}),wait=(r,minutes)=>simulateTurn(r.state,{kind:'wait',minutes});
 const mutual=wait(choose,2),betray=wait(mutual,2),early=wait(betray,2),repair=wait(early,9),forgive=wait(repair,1),ended=wait(forgive,4),later=wait(ended,60),whole=wait(choose,80);
 const all=records(ended.state.memory),secret=all.find(r=>r.id==='event-routine-0-mutual');
 const checks={
  cooperation:n(stopped).connections.n2.trust===27&&n(stopped,1).connections.n1.trust===47&&n(stopped).connections.n2.sympathy===24&&!tie(stopped,0,1).partnered,
  friendship:bondKind(n(stopped,1),n(stopped))==='friend'&&bondKind(n(stopped),n(stopped,1))==='acquaintance',
  individuality:tie(stopped,2,0).attraction===60&&tie(stopped,0,2).attraction===0&&n(stopped,2).connections.n1.jealousy===5&&!n(stopped).connections.n3,
  refusal:outcome(stopped,'one-sided')==='applied'&&tie(stopped,0,2).boundary==='closed'&&!tie(stopped,2,0).partnered&&outcome(mutual,'retry')==='skipped',
  mutual:tie(mutual,0,1).partnered&&tie(mutual,1,0).partnered&&mutual.checkpointDue.includes('significant social event'),
  conflict:tie(betray,0,1).grievance===52&&n(betray).connections.n2.trust===-6&&n(betray).social.hurt>300&&tie(betray,1,0).grievance===6,
  apology:tie(early,0,1).apology&&outcome(early,'early')==='skipped'&&tie(early,0,1).grievance===52,
  repair:tie(repair,0,1).grievance===16&&tie(repair,0,1).apology&&outcome(forgive,'forgive')==='applied'&&tie(forgive,0,1).grievance===0&&!tie(forgive,0,1).apology,
  separation:!tie(ended,0,1).partnered&&!tie(ended,1,0).partnered&&outcome(ended,'retry-ended')==='skipped'&&outcome(ended,'reopen')==='applied'&&tie(ended,1,0).boundary==='closed'&&outcome(ended,'retry-closed')==='skipped',
  chronology:n(later,1).social.hurt===Math.max(0,n(ended,1).social.hurt-60)&&JSON.stringify(later.state.simulation.npcs)===JSON.stringify(whole.state.simulation.npcs),
  pause:JSON.stringify(menu.state)===original&&!paused.changed&&JSON.stringify(paused.state)===JSON.stringify(stopped.state)&&JSON.stringify(choose.state.simulation.npcs)===JSON.stringify(stopped.state.simulation.npcs),
  privacy:secret?.visibility==='hidden'&&npcContext(ended.state.memory,'n1').some(r=>r.id===secret.id)&&!npcContext(ended.state.memory,'n3').some(r=>r.id===secret.id)&&!JSON.stringify(ended.view).includes('романтические отношения')&&!JSON.stringify(ended.view).includes('attraction')&&!JSON.stringify(ended.view).includes('grievance'),
  isolation:JSON.stringify(s)===original&&s.memory.significant_turns===0
 };
 return {checks};
}
