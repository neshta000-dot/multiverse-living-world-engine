import {economyFixture} from './economy-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {calendarAt,weatherAt} from './geography.js';
import {records} from './memory.js';
export function geographyFixture(){
 const s=economyFixture(),w=s.simulation;
 w.locations[0].name='Деревня';w.locations[1].name='Город';
 w.locations.push({id:'c',name:'PRIVATE_VALLEY'});
 w.routes.push({from:'a',to:'c',minutes:15});
 const climate=(temperature,pattern)=>({temperature,pattern});
 const mode=(kind,minutes,closed=[],slow=[])=>({kind,minutes,closed,slow});
 w.geography={calendar:{offset:0,weatherMinutes:60,seasons:[{name:'Весна',days:1,sunrise:360,sunset:1080},{name:'Зима',days:1,sunrise:480,sunset:960}]},
 regions:[{id:'plain',name:'Равнина',phase:0,climate:[climate(15,['clear','storm','rain']),climate(-5,['snow'])]},{id:'mountain',name:'PRIVATE_REGION',phase:0,climate:[climate(5,['fog']),climate(-15,['snow'])]}],
 sites:[{location:'a',region:'plain',terrain:'Лесная равнина',kind:'village'},{location:'b',region:'plain',terrain:'Долина',kind:'city'},{location:'c',region:'mountain',terrain:'Горы',kind:'wild'}],
 links:[{from:'a',to:'b',distance:10,discoverable:true,modes:[mode('walk',10,['storm'],['rain']),mode('ride',5,['storm']),mode('boat',8,['storm'])]},{from:'a',to:'c',distance:15,discoverable:true,modes:[mode('walk',15,['storm'])]}],
 known:['a','b'],species:[{id:'deer',name:'Олени',location:'a',kind:'fauna',observable:true,population:9,capacity:10,growth:2,stress:['snow']},{id:'herbs',name:'Травы',location:'a',kind:'flora',observable:true,population:4,capacity:5,growth:2,stress:[]},{id:'rare',name:'PRIVATE_SPECIES',location:'a',kind:'flora',observable:false,population:1,capacity:2,growth:1,stress:[]}],
 renewables:[{node:'woodland',capacity:6,growth:2,closed:['storm'],stress:['storm']}]};
 return s;
}
const w=r=>r.state.simulation,step=(s,minutes)=>simulateTurn(s,{kind:'wait',minutes}),move=(s,mode='walk')=>simulateTurn(s,{kind:'move',destination:'b',mode});
const gather=s=>simulateTurn(s,{kind:'economy',mode:'gather',id:'woodland'});
const reject=f=>{try{f();return false}catch{return true}};
const at=m=>{const s=geographyFixture();s.simulation.minute=m;return s};
export function geographyDiagnostics(){
 const s=geographyFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'}),explored=simulateTurn(s,parseFreeAction(s,'Исследую окрестности')),walk=move(s),ride=move(s,'ride'),boat=move(s,'boat');
 const rain=move(at(120)),stop=move(at(55)),storm=at(60),gatherStop=gather(at(58)),harvest=gather(s),winter=step(harvest.state,1435),split=step(step(harvest.state,720).state,715);
 const pause=at(55);pause.simulation.events=[{id:'choice',kind:'decision',due:58,text:'Решение',visibility:'player',done:false,witnesses:[],options:[{id:'yes',text:'Да'},{id:'no',text:'Нет'}]}];
 const halted=move(pause),blocked=step(halted.state,10);
 const round=step(winter.state,1440),observed=simulateTurn(s,{kind:'observe'});
 const hidden=JSON.stringify(menu.view);
 const npc=at(60);npc.simulation.routines=[{id:'leave',kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrival',at:60},{id:'arrival',kind:'arrive',npc:'n1',departure:'leave',at:70}];
 const npcStop=step(npc,15);
 return {checks:{
 map:menu.view.geography.region==='Равнина'&&menu.view.geography.routes[0].distance===10&&walk.view.geography.kind==='city',
 discovery:parseFreeAction(s,'Иду в PRIVATE_VALLEY').kind==='clarify'&&explored.view.geography.known.includes('PRIVATE_VALLEY')&&w(explored).minute===5&&explored.checkpointDue.includes('geography discovery'),
 transport:w(walk).minute===10&&w(ride).minute===5&&w(boat).minute===8&&parseFreeAction(s,'Еду в город верхом').mode==='ride'&&reject(()=>move(s,'fly')),
 weather:weatherAt(w(menu),'a').kind==='clear'&&weatherAt(w(menu),'a',60).kind==='storm'&&weatherAt(w(menu),'c').kind==='fog',
 climate:calendarAt(w(menu),1440).season==='Зима'&&weatherAt(w(menu),'a',1440).temperature===-7&&calendarAt(w(menu),2880).year===2,
 daylight:!calendarAt(w(menu),300).daylight&&calendarAt(w(menu),400).daylight&&!calendarAt(w(menu),1440+400).daylight,
 travel:w(rain).minute===140&&w(stop).minute===60&&w(stop).location==='a'&&reject(()=>move(storm))&&records(stop.state.memory).some(r=>r.id.endsWith('weather-stop')),
 npc:w(npcStop).npcs[0].location==='a'&&!w(npcStop).npcs[0].transit,
 economy:w(harvest).economy.nodes[0].remaining===2&&w(gatherStop).economy.nodes[0].remaining===4&&reject(()=>gather(storm))&&w(winter).economy.nodes[0].remaining===4&&w(round).economy.nodes[0].remaining===6&&w(round).economy.nodes[2].remaining===3,
 ecology:w(winter).geography.species[0].population===7&&w(winter).geography.species[1].population===5&&w(round).geography.species[0].population===9,
 privacy:!hidden.includes('PRIVATE_')&&!JSON.stringify(winter.view).includes('PRIVATE_')&&records(winter.state.memory).some(r=>r.id.startsWith('event-nature-')&&r.visibility==='hidden')&&records(observed.state.memory).some(r=>r.text.includes('Погода: Ясно')),
 time:w(halted).minute===58&&w(halted).location==='a'&&!blocked.changed&&JSON.stringify(w(winter).geography)===JSON.stringify(w(split).geography)&&JSON.stringify(w(winter).economy)===JSON.stringify(w(split).economy)&&new Set(w(round).events.map(e=>e.id)).size===w(round).events.length,
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original&&s.memory.significant_turns===0
 }};
}
