import {developmentFixture} from './progression-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {composeTechnique} from './research.js';
import {records,npcContext} from './memory.js';
const source=(id,name,power,cost,control=0,lineage=null)=>({id,name,system:'aether',power,cost,control,lineage});
const step=(s,minutes)=>simulateTurn(s,{kind:'wait',minutes});
const w=r=>r.state.simulation;
export function researchFixture(){
 const s=developmentFixture(),x=s.simulation;
 x.research={system:'aether',maxPower:60,labs:['a','b'],catalog:[source('light','Свет',30,8),source('pulse','Импульс',40,12),source('foreign','PRIVATE_INHERITED',60,20,0,'other')],minutes:10,effort:5,requiredControl:10};
 for(const [i,n] of x.npcs.entries()){
  n.name=i?'Скрытый исследователь':'Наставник';
  n.goals=['learn','rest'];n.psychology={fatigue:0,socialNeed:0,stress:0,sociability:0,persistence:80,caution:0,goals:[{id:'learn',mode:'work',base:1000},{id:'rest',mode:'rest',base:0}],activeGoal:'learn'};
  n.research={lineage:'synthetic',talent:i?1:3,potential:60,control:i?10:5,goal:'learn',known:['light','pulse'],created:[],session:null};
 }
 x.routines=[];
 for(const [i,n] of x.npcs.entries())for(let j=0;j<4;j++){
  const at=1+j*20,root='r'+i+'-'+j,location=n.location;
  x.routines.push({id:root+'s',kind:'researchStart',npc:n.id,location,at,finish:root+'f'},{id:root+'f',kind:'researchFinish',npc:n.id,location,at:at+10,start:root+'s'});
 }
 return s;
}
export function researchDiagnostics(){
 const s=researchFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'}),first=step(s,11),second=step(first.state,20),third=step(second.state,20),fourth=step(third.state,20);
 const p=w(first).npcs[0].research,q=w(first).npcs[1].research,done=w(third).npcs[0].research;
 const split=step(step(s,7).state,4);
 const stop=researchFixture();stop.simulation.events=[{id:'decision',due:5,text:'Пауза перед решением',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];
 const halted=step(stop,11),blocked=step(halted.state,6);
 const departed=researchFixture();departed.simulation.routines.push({id:'leave',kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrive',at:3},{id:'arrive',kind:'arrive',npc:'n1',departure:'leave',at:13});
 const away=step(departed,11);
 const tired=researchFixture();tired.simulation.npcs[0].psychology.fatigue=900;tired.simulation.npcs[0].psychology.activeGoal='rest';const rested=step(tired,11);
 const learner=researchFixture();learner.simulation.npcs[0].research.known=['light'];const learnt=step(learner,11);
 const player=researchFixture();player.simulation.routines=[];
 const act=(s,mode,id)=>simulateTurn(s,{kind:'develop',mode,id}).state;
 // Two known authored components and explicit practice; no free granting.
 let ps=act(player,'practice','strength');ps=act(ps,'study','spark');ps=act(ps,'awaken','private');
 const low=parseFreeAction(ps,'Создаю технику Искра + PRIVATE_SYNTHETIC_GIFT');
 const failed=simulateTurn(ps,low);
 ps=act(failed.state,'practice','strength');
 const action=parseFreeAction(ps,'Создаю технику Искра + PRIVATE_SYNTHETIC_GIFT'),created=simulateTurn(ps,action),mix=w(created).progression.techniques.find(t=>t.id.startsWith('mix-'));
 const equipped=act(created.state,'equip',mix.id);
 const wrong=source('x','Чужое',35,5);wrong.system='other';
 const visible=JSON.stringify(first.view);
 return {checks:{
 autonomy:p.control===8&&p.created.length===0&&q.created.length===1,
 talent:w(second).npcs[0].research.control===11&&q.control===10,
 goals:w(rested).npcs[0].research.control===5&&w(rested).npcs[0].research.created.length===0,
 learning:w(learnt).npcs[0].research.known.includes('pulse')&&!w(learnt).npcs[0].research.known.includes('foreign'),
 composition:done.created.length===1&&done.created[0].power===47&&done.created[0].cost===20,
 limits:composeTechnique(source('a','A',30,5),wrong,'aether',60)===null&&composeTechnique(source('a','A',30,5),source('a','A',30,5),'aether',60)===null&&composeTechnique(source('a','A',30,80),source('b','B',40,40),'aether',60)===null,
 repeat:w(fourth).npcs[0].research.created.length===1&&w(third).combat.opponent.ability.power===47&&w(third).combat.player.power===40,
 failure:records(first.state.memory).some(r=>r.text.includes('без новой техники'))&&p.created.length===0,
 interruption:w(halted).minute===5&&w(halted).npcs[0].research.session!==null&&!blocked.changed&&w(away).npcs[0].research.control===5,
 consistency:JSON.stringify(w(split).npcs)===JSON.stringify(w(first).npcs),
 privacy:!visible.includes('Скрытый исследователь')&&!visible.includes('PRIVATE_INHERITED')&&npcContext(first.state.memory,'n2').some(r=>r.text.includes('создаёт технику'))&&!npcContext(first.state.memory,'n1').some(r=>r.text.includes('Скрытый исследователь')),
 player:low.kind==='develop'&&w(failed).progression.techniques.length===ps.simulation.progression.techniques.length&&action.kind==='develop'&&mix.power===60&&equipped.simulation.combat.player.ability.power===60&&parseFreeAction(created.state,'Создаю технику PRIVATE_SYNTHETIC_GIFT + Искра').kind==='clarify',
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original&&s.memory.significant_turns===0
 }};
}
