import {geographyFixture} from './geography-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {records,npcContext} from './memory.js';
const task=(kind,location,job=null)=>({kind,location,job});
const line=(id,title,extra={})=>({id,title,location:'a',npc:'n1',goal:'synthetic',public:true,timeline:'both',at:2,until:12,after:20,chance:100,gates:[],task:task('work','a','work'),trustReward:5,...extra});
export function storylineFixture(){
 const s=geographyFixture(),w=s.simulation;
 w.npcs[1].name='Посланник';
 w.politics={factions:[{id:'f1',name:'Север',public:true,kind:'state',goal:'cooperate',supplies:50,need:5,leader:'n1',members:['n1']},{id:'f2',name:'Юг',public:true,kind:'state',goal:'cooperate',supplies:50,need:5,leader:'n2',members:['n2']}],relations:[{a:'f1',b:'f2',trustAB:25,trustBA:25,pact:'none',embargoA:false,embargoB:false}],territories:[{location:'a',controller:'f1',policy:'open',minRep:0},{location:'b',controller:'f2',policy:'open',minRep:0}],agenda:[],player:{member:null,reputation:[],permits:[]},bulletins:[]};
 const lines=[
 line('supply','Помощь мастерской',{gates:[{kind:'stock',node:'woodland',below:5},{kind:'weather',value:'clear'}]}),
 line('private','PRIVATE_STORY',{public:false,location:'b',npc:'n2',goal:'work',task:task('observe','b'),trustReward:0}),
 line('success','Новый заказ',{at:21,until:30,after:40,gates:[{kind:'previous',line:'supply',value:'completed'},{kind:'trust',min:5}],task:task('observe','a')}),
 line('other','Самостоятельный заказ',{at:21,until:30,after:40,gates:[{kind:'previous',line:'supply',value:'npc'}],task:task('observe','a')}),
 line('canon','Каноническая возможность',{at:4,until:16,after:18,timeline:'canonical',task:task('visit','b')}),
 line('alternate','Альтернативная возможность',{at:4,until:16,after:18,timeline:'alternate',task:task('visit','b')}),
 line('chance','Проверка вероятности',{at:3,until:16,after:18,chance:0}),
 line('chance50','Ограниченная случайность',{at:3,until:16,after:18,chance:50}),
 line('treaty','Договорная возможность',{at:3,until:16,after:18,gates:[{kind:'pact',a:'f1',b:'f2',value:'alliance'}]}),
 line('remote','Дальнее известие',{location:'b',npc:'n2',goal:'work',at:2,until:25,after:30,task:task('observe','b')})
 ];
 w.storylines={seed:1234,timeline:'canonical',lines,progress:lines.map(l=>({id:l.id,phase:'dormant',known:null,outcome:null}))};
 return s;
}
const w=r=>r.state.simulation,p=(r,k)=>w(r).storylines.progress.find(x=>x.id===k);
const step=(s,minutes)=>simulateTurn(s,{kind:'wait',minutes});
const choose=(s,mode,id='supply')=>simulateTurn(s,{kind:'storyline',mode,id});
const work=s=>simulateTurn(s,{kind:'economy',mode:'work',id:'work'});
const reject=f=>{try{f();return false}catch{return true}};
export function storylineDiagnostics(){
 const s=storylineFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'}),offered=step(s,2),accepted=choose(offered.state,'accept'),completed=work(accepted.state),after=step(completed.state,13),again=step(after.state,1);
 const noAccept=step(s,21),split=step(step(s,3).state,18),declined=choose(offered.state,'decline'),abandoned=choose(accepted.state,'abandon');
 const workEarly=work(offered.state),unavailable=storylineFixture();unavailable.simulation.npcs[0].location='b';const missed=step(unavailable,21);
 const alt=storylineFixture();alt.simulation.storylines.timeline='alternate';const alternate=step(alt,4);
 const treaty=storylineFixture();treaty.simulation.npcs[1].location='a';treaty.simulation.politics.agenda=[{id:'talks',kind:'talks',location:'a',at:1,a:'f1',b:'f2'}];const pact=step(treaty,3);
 const stock=storylineFixture();stock.simulation.economy.nodes[0].remaining=5;const noStock=step(stock,2);
 const badWeather=storylineFixture();badWeather.simulation.geography.regions[0].climate[0].pattern=['storm'];const noWeather=step(badWeather,2);
 const paused=structuredClone(accepted.state);paused.simulation.events.push({id:'choice',kind:'decision',due:5,text:'Решение',visibility:'player',done:false,witnesses:[],options:[{id:'yes',text:'Да'},{id:'no',text:'Нет'}]});
 const stopped=work(paused),stalled=step(stopped.state,5);
 const late=step(accepted.state,8),lateWork=work(late.state);
 const remote=simulateTurn(offered.state,{kind:'move',destination:'b'});
 const repeated=step(again.state,30);
 const record=records(completed.state.memory).find(r=>r.id.includes('-quest-supply'));
 return {checks:{
 opportunities:p(offered,'supply').phase==='open'&&p(menu,'supply').phase==='dormant'&&p(noStock,'supply').phase==='skipped'&&p(noWeather,'supply').phase==='skipped',
 choice:p(accepted,'supply').phase==='accepted'&&p(declined,'supply').phase==='declined'&&p(abandoned,'supply').phase==='abandoned'&&parseFreeAction(offered.state,'Принимаю задание помощь мастерской').kind==='storyline'&&reject(()=>choose(s,'accept')),
 evidence:p(completed,'supply').phase==='completed'&&p(workEarly,'supply').phase==='open'&&record?.refs.includes('turn-3-economy')&&w(completed).economy.accounts[0].cash===62,
 deadline:p(lateWork,'supply').phase==='npc'&&p(missed,'supply').phase==='missed'&&p(noAccept,'supply').phase==='npc',
 autonomy:w(noAccept).npcs[0].goalProgress.synthetic>=1&&w(noAccept).npcs[1].goalProgress.work===1&&p(noAccept,'private').phase==='npc',
 consequence:w(completed).npcs[0].relations.trust===0&&w(after).npcs[0].relations.trust===5&&w(repeated).npcs[0].relations.trust===5&&p(after,'supply').outcome==='completed',
 branches:p(after,'success').phase==='open'&&p(after,'other').phase==='skipped'&&p(noAccept,'success').phase==='skipped'&&p(noAccept,'other').phase==='open',
 timelines:p(noAccept,'canon').phase!=='skipped'&&p(noAccept,'alternate').phase==='skipped'&&p(alternate,'canon').phase==='skipped'&&p(alternate,'alternate').phase==='open',
 chance:p(noAccept,'chance').phase==='skipped'&&p(noAccept,'chance50').phase===p(split,'chance50').phase&&JSON.stringify(w(noAccept).storylines)===JSON.stringify(w(split).storylines),
 diplomacy:p(pact,'treaty').phase==='open'&&p(noAccept,'treaty').phase==='skipped',
 discovery:!offered.view.storylines.some(x=>x.id==='remote')&&remote.view.storylines.some(x=>x.id==='remote')&&!JSON.stringify(noAccept.view).includes('PRIVATE_STORY')&&npcContext(noAccept.state.memory,'n2').some(r=>r.text.includes('PRIVATE_STORY'))&&!npcContext(noAccept.state.memory,'n1').some(r=>r.text.includes('PRIVATE_STORY')),
 interruption:w(stopped).minute===5&&p(stopped,'supply').phase==='accepted'&&w(stopped).economy.accounts[0].cash===50&&!stalled.changed,
 memory:completed.checkpointDue.includes('quest completed')&&after.checkpointDue.includes('storyline event')&&new Set(records(repeated.state.memory).map(x=>x.id)).size===records(repeated.state.memory).length,
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original&&s.memory.significant_turns===0
 }};
}
