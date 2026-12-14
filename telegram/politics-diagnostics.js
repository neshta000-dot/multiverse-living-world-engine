import {economyFixture} from './economy-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {records,npcContext} from './memory.js';
import {canEnter,canPoliticalTrade} from './politics.js';
const f=(id,name,leader,goal='cooperate',supplies=50,need=5,pub=true)=>({id,name,public:pub,kind:'state',goal,supplies,need,leader,members:[leader]});
export function politicsFixture(){
 const s=economyFixture(),w=s.simulation;
 // Both delegates at the negotiating hall; another faction remains private.
 w.locations[0].name='Площадь';w.locations[1].name='Город';w.npcs[0].name='Делегат';w.npcs[1].name='Посланник';w.npcs[1].location='a';
 w.npcs.push({id:'n3',name:'Скрытый делегат',location:'b',temperament:'neutral',goals:[],relations:{}});
 w.politics={factions:[f('f1','Север', 'n1'),f('f2','Юг','n2','cooperate',2,5),f('f3','PRIVATE_FACTION','n3','guard',20,5,false)],
 relations:[{a:'f1',b:'f2',trustAB:25,trustBA:25,pact:'none',embargoA:false,embargoB:false}],
 territories:[{location:'a',controller:'f1',policy:'open',minRep:0},{location:'b',controller:'f2',policy:'open',minRep:10}],
 agenda:[{id:'talks',kind:'talks',location:'a',at:1,a:'f1',b:'f2'},{id:'news',kind:'news',location:'b',at:3,source:'talks'},{id:'resupply',kind:'delivery',location:'a',at:4,a:'f1',b:'f2',amount:10},{id:'council',kind:'council',location:'a',at:5,faction:'f1'},{id:'private',kind:'council',location:'b',at:2,faction:'f3'}],
 player:{member:null,reputation:[],permits:[]},bulletins:[]};
 return s;
}
const w=r=>r.state.simulation,p=r=>w(r).politics,step=(s,minutes)=>simulateTurn(s,{kind:'wait',minutes});
const reject=(s,input)=>{try{simulateTurn(s,input);return false}catch{return true}};
export function politicsDiagnostics(){
 const s=politicsFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'}),all=step(s,5),split=step(step(s,2).state,3),travel=simulateTurn(s,{kind:'move',destination:'b'});
 const hostile=politicsFixture();hostile.simulation.politics.factions[1].goal='guard';hostile.simulation.politics.relations[0].trustBA=-10;hostile.simulation.politics.player.member='f2';
 const embargo=step(hostile,1);
 const decline=politicsFixture();decline.simulation.politics.factions[1].goal='guard';decline.simulation.politics.relations[0].trustBA=5;const refused=step(decline,1);
 const trade=politicsFixture();trade.simulation.politics.factions[1].goal='trade';const agreement=step(trade,1);
 const border=politicsFixture();border.simulation.politics.territories[1].policy='members';border.simulation.politics.player.reputation=[{faction:'f2',value:20}];
 const permit=simulateTurn(border,{kind:'civic',mode:'permit',id:'f2',destination:'b'}),join=simulateTurn(border,{kind:'civic',mode:'join',id:'f2'}),leave=simulateTurn(join.state,{kind:'civic',mode:'leave',id:'f2'});
 const shortage=politicsFixture();shortage.simulation.politics.factions[1].goal='guard';shortage.simulation.politics.agenda=[{id:'shortage',kind:'council',location:'a',at:2,faction:'f2'}];const blocked=simulateTurn(shortage,{kind:'move',destination:'b'});
 const job=simulateTurn(s,{kind:'economy',mode:'work',id:'work'});
 const pause=politicsFixture();pause.simulation.events=[{id:'stop',due:1,text:'Решение',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];const halted=step(pause,5);
 const missing=politicsFixture();missing.simulation.npcs[1].location='b';const noMeeting=step(missing,5);
 const privateText='PRIVATE_FACTION';
 return {checks:{
 autonomy:p(all).relations[0].pact==='alliance'&&p(all).relations[0].trustAB===30&&p(all).relations[0].trustBA===30,
 diplomacy:p(agreement).relations[0].pact==='trade'&&p(refused).relations[0].pact==='none'&&p(noMeeting).relations[0].pact==='none',
 embargo:p(embargo).relations[0].embargoB&&!p(embargo).relations[0].embargoA&&p(embargo).relations[0].pact==='none'&&!canPoliticalTrade(w(embargo),'player','n1')&&reject(embargo.state,{kind:'economy',mode:'buy',id:'market',item:'wood',qty:1}),
 supply:p(all).factions[0].supplies===35&&p(all).factions[1].supplies===12&&p(all).factions[2].supplies===15,
 territory:p(blocked).territories[1].policy==='reputation'&&w(blocked).location==='a'&&w(blocked).minute===10&&!canEnter(w(blocked),'a','b'),
 borders:!canEnter(border.simulation,'a','b')&&canEnter(w(permit),'a','b')&&canEnter(w(join),'a','b')&&!canEnter(w(leave),'a','b'),
 agency:p(join).player.member==='f2'&&p(leave).player.member===null&&p(permit).player.permits.includes('b')&&reject(s,{kind:'civic',mode:'join',id:'f2'})&&parseFreeAction(border,'Вступаю в юг').kind==='civic',
 reputation:p(job).player.reputation.some(r=>r.faction==='f1'&&r.value===2)&&p(all).player.reputation.length===0,
 news:p(all).bulletins.length===1&&all.view.politics.news.length===0&&travel.view.politics.news[0].includes('заключён союз')&&travel.view.politics.authority==='Юг'&&p(noMeeting).bulletins.length===0&&records(travel.state.memory).some(r=>r.id.startsWith('bulletin-')&&r.visibility==='player'),
 knowledge:!JSON.stringify(all.view).includes(privateText)&&npcContext(all.state.memory,'n3').some(r=>r.text.includes(privateText))&&!npcContext(all.state.memory,'n1').some(r=>r.text.includes(privateText)),
 time:w(halted).minute===1&&p(halted).relations[0].pact==='none'&&!step(halted.state,5).changed&&JSON.stringify(p(all))===JSON.stringify(p(split)),
 memory:records(all.state.memory).some(r=>r.kind==='world'&&r.text.includes('заключён союз'))&&all.checkpointDue.includes('political event'),
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original&&s.memory.significant_turns===0
 }};
}
