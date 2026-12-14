import {combatFixture} from './combat-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {records,npcContext} from './memory.js';
const product=(id,name,weight,price,slot=null,maxCondition=null)=>({id,name,weight,price,slot,maxCondition});
const stock=(id,qty,condition=null)=>({id,qty,condition});
const acc=(owner,cash,items,capacity=100,equipped={})=>({owner,cash,capacity,items,equipped:{tool:null,weapon:null,armor:null,clothing:null,...equipped}});
const action=(s,mode,id,extra={})=>simulateTurn(s,{kind:'economy',mode,id,...extra});
const e=r=>r.state.simulation.economy;
const a=(r,owner='player')=>e(r).accounts.find(x=>x.owner===owner);
const q=(r,id,owner='player')=>a(r,owner).items.find(x=>x.id===id)?.qty??0;
const c=(r,id)=>a(r).items.find(x=>x.id===id)?.condition;
const total=r=>e(r).accounts.reduce((sum,x)=>sum+x.cash,0);
const reject=(s,mode,id,extra={})=>{try{action(s,mode,id,extra);return false}catch{return true}};
const result=state=>({state});
export function economyFixture(){
 const s=combatFixture(),w=s.simulation;w.events=[];w.combat.status='surrendered';w.npcs[0].name='Торговец';w.npcs[1].name='PRIVATE_TRADER';w.npcs[1].goals=['work'];
 w.economy={currency:'монеты',catalog:[product('wood','Древесина',1,5),product('cloth','Ткань',1,10),product('tool','Инструмент',2,20,'tool',3),product('armor','Доспех',3,30,'armor',2),product('blade','Учебный клинок',2,20,'weapon',2),product('coat','Плащ',2,10,'clothing',5),product('box','Ящик',2,15)],
 accounts:[acc('player',50,[stock('tool',1,3),stock('blade',1,2),stock('armor',1,2)],30,{tool:'tool',weapon:'blade',armor:'armor'}),acc('n1',100,[stock('wood',4),stock('cloth',4)],100),acc('n2',30,[])],
 nodes:[{id:'woodland',name:'Древесину',location:'a',owner:null,item:'wood',remaining:4,yield:2,minutes:5,tool:'tool',wear:1},{id:'private',name:'Частный ресурс',location:'a',owner:'n1',item:'wood',remaining:10,yield:2,minutes:5,tool:null,wear:0},{id:'remote',name:'Дальний ресурс',location:'b',owner:null,item:'wood',remaining:3,yield:1,minutes:5,tool:null,wear:0}],
 recipes:[{id:'box',name:'Ящик',location:'a',property:'shop',inputs:[{id:'wood',qty:2}],output:'box',qty:1,minutes:5,tool:'tool',wear:1},{id:'repair',name:'Ремонт инструмента',location:'a',property:'shop',inputs:[{id:'wood',qty:1}],output:'tool',qty:1,minutes:5,tool:null,wear:0},{id:'coat',name:'Плащ',location:'a',property:'private-shop',inputs:[{id:'cloth',qty:2}],output:'coat',qty:1,minutes:5,tool:null,wear:0}],
 jobs:[{id:'work',name:'У торговца',location:'a',employer:'n1',minutes:5,pay:12}],
 markets:[{id:'market',name:'Торговца',location:'a',merchant:'n1',offers:[{item:'wood',target:4},{item:'cloth',target:4},{item:'box',target:2}]}],
 properties:[{id:'shop',name:'Мастерская',location:'a',owner:'player'},{id:'private-shop',name:'PRIVATE_WORKSHOP',location:'a',owner:'n1'}],sessions:[]};
 return s;
}
function schedule(w,n,id,location,mode,target,start,minutes,extra={}){
 const input={mode,id:target,...extra};w.routines??=[];
 w.routines.push({id:id+'s',npc:n,kind:'economyStart',location,goal:'work',at:start,finish:id+'f',input},{id:id+'f',npc:n,kind:'economyFinish',location,goal:'work',at:start+minutes,start:id+'s',input});
}
export function economyDiagnostics(){
 const s=economyFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'});
 const gather=action(s,'gather','woodland'),gather2=action(gather.state,'gather','woodland'),craft=action(gather2.state,'craft','box'),repair=action(craft.state,'repair','tool',{recipe:'repair'});
 const buy=action(s,'buy','market',{item:'wood',qty:2}),sell=action(buy.state,'sell','market',{item:'wood',qty:2}),work=action(s,'work','work');
 const equip=action(s,'unequip','tool'),reequip=action(equip.state,'equip','tool');
 const constrained=economyFixture();constrained.simulation.economy.accounts[0].capacity=7;
 const poor=economyFixture();poor.simulation.economy.accounts[0].cash=0;
 const noFunds=economyFixture();noFunds.simulation.economy.accounts[1].cash=0;
 const pause=economyFixture();pause.simulation.events=[{id:'decision',due:2,text:'Решение',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];const stopped=action(pause,'gather','woodland');
 const absent=economyFixture();absent.simulation.routines=[{id:'depart',kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrive',at:2},{id:'arrive',kind:'arrive',npc:'n1',departure:'depart',at:12}];const interrupted=action(absent,'work','work');
 const world=economyFixture();schedule(world.simulation,'n2','collect','b','gather','remote',1,5);
 const off=simulateTurn(world,{kind:'wait',minutes:6}),offSplit=simulateTurn(simulateTurn(world,{kind:'wait',minutes:3}).state,{kind:'wait',minutes:3});
 const race=economyFixture();race.simulation.npcs[1].location='a';schedule(race.simulation,'n2','buy','a','buy','market',0,1,{item:'wood',qty:2});const raceResult=action(race,'buy','market',{item:'wood',qty:1});
 const fight=economyFixture();fight.simulation.combat.status='active';const round=simulateTurn(fight,{kind:'combat',action:'strike'});
 return {checks:{
 inventory:q(gather,'wood')===2&&gather.view.economy.weight===9&&reject(constrained,'gather','woodland'),
 resources:e(gather2).nodes[0].remaining===0&&reject(gather2.state,'gather','woodland')&&gather2.state.simulation.minute===10,
 ownership:reject(s,'gather','private')&&reject(s,'gather','remote')&&gather.view.economy.properties.includes('Мастерская')&&!JSON.stringify(gather.view).includes('PRIVATE_WORKSHOP'),
 prices:buy.view.economy.markets[0].offers[0].buy===8&&a(buy).cash<50&&a(sell).cash<=50,
 trade:q(buy,'wood')===2&&q(buy,'wood','n1')===2&&q(sell,'wood')===0&&q(sell,'wood','n1')===4&&total(buy)===total(result(s))&&total(sell)===total(result(s)),
 limits:reject(poor,'buy','market',{item:'wood',qty:1})&&reject(s,'buy','market',{item:'wood',qty:5})&&reject(s,'sell','market',{item:'wood',qty:1})&&reject(noFunds,'work','work'),
 craft:q(craft,'box')===1&&q(craft,'wood')===2&&reject(s,'craft','box')&&reject(craft.state,'gather','woodland'),
 condition:c(craft,'tool')===0&&a(craft).equipped.tool===null&&c(repair,'tool')===3&&q(repair,'wood')===1&&a(repair).equipped.tool===null,
 equipment:a(equip).equipped.tool===null&&a(reequip).equipped.tool==='tool'&&c(round,'blade')===1&&c(round,'armor')===1,
 employment:a(work).cash===62&&a(work,'n1').cash===88&&total(work)===total(result(s)),
 interruption:q(stopped,'wood')===0&&e(stopped).nodes[0].remaining===4&&a(interrupted).cash===50&&a(raceResult).cash===50&&q(raceResult,'wood','n2')===2,
 autonomous:q(off,'wood','n2')===1&&e(off).nodes[2].remaining===2&&JSON.stringify(e(off))===JSON.stringify(e(offSplit)),
 memory:records(craft.state.memory).some(r=>r.kind==='economy'&&r.text.includes('Ящик'))&&npcContext(off.state.memory,'n2').some(r=>r.text.includes('PRIVATE_TRADER'))&&!JSON.stringify(off.view).includes('PRIVATE_TRADER'),
 agency:parseFreeAction(s,'Добываю древесину').kind==='economy'&&parseFreeAction(s,'Покупаю 2 древесина у торговца').kind==='economy'&&parseFreeAction(poor,'Покупаю 2 древесина у торговца').kind==='clarify',
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original
 }};
}
