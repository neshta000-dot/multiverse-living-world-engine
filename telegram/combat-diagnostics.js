// Synthetic encounter only: no health facts about a real person, no real equipment.
import {diagnosticFixture,simulateTurn} from './simulation.js';
import {npcCombatChoice,permittedActions} from './combat.js';
import {parseFreeAction} from './dynamic.js';
import {records,npcContext} from './memory.js';
const fighter=(extra={})=>({condition:100,stamina:100,energy:40,strain:0,power:40,reaction:40,durability:20,regen:1,ability:null,style:'balanced',...extra});
export function combatFixture(){
 const s=diagnosticFixture(),w=s.simulation;
 w.npcs[0].name='Учебный противник';
 w.events=[{id:'choice',due:1,text:'Нужно принять решение перед продолжением.',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'Продолжить'},{id:'b',text:'Остановиться'}]}];
 w.combat={rules:{energySystem:'aether',maxEnergyPower:60,safeLocations:['a']},
  player:fighter({ability:{system:'aether',power:50,cost:15}}),opponent:fighter({power:24,style:'assertive',regen:0}),opponentId:'n1',status:'active',round:0,kits:1};
 return s;
}
const battle=()=>{const s=combatFixture();s.simulation.events=[];return s;};
const turn=(s,action)=>simulateTurn(s,{kind:'combat',action});
export function combatDiagnostics(){
 const s=combatFixture(),original=JSON.stringify(s),base=battle(),c=r=>r.state.simulation.combat;
 const menu=simulateTurn(s,{kind:'menu'}),stop=turn(s,'strike'),pause=turn(stop.state,'strike'),choose=simulateTurn(stop.state,{kind:'choose',option:'a'}),strike=turn(choose.state,'strike');
 const guard=turn(base,'guard'),dodge=turn(base,'dodge'),energy=turn(base,'energy');
 const wrong=battle();wrong.simulation.combat.rules.energySystem='different';
 const capped=battle();c({state:capped}).rules.maxEnergyPower=20;
 const exhausted=battle();exhausted.simulation.combat.player.stamina=0;
 const injured=battle();injured.simulation.combat.player.condition=15;injured.simulation.combat.player.strain=85;
 const strong=battle();strong.simulation.combat.player.power=100;strong.simulation.combat.opponent.condition=20;
 const win=turn(strong,'strike');
 const weak=battle();weak.simulation.combat.player.condition=1;const loss=turn(weak,'strike');
 const drawFixture=battle();drawFixture.simulation.combat.player.condition=31;drawFixture.simulation.combat.opponent.condition=31;drawFixture.simulation.combat.player.power=100;drawFixture.simulation.combat.opponent.power=100;const draw=turn(drawFixture,'strike');
 const retreatFixture=battle();retreatFixture.simulation.combat.opponent.style='cautious';const retreat=turn(retreatFixture,'retreat'),blocked=turn(base,'retreat'),surrender=turn(base,'surrender');
 const hurt=turn(strike.state,'surrender');const rest=simulateTurn(hurt.state,{kind:'recover',mode:'rest',minutes:4}),care=simulateTurn(rest.state,{kind:'recover',mode:'care',minutes:5});
 const secondCare=parseFreeAction(care.state,'Использую ресурс восстановления');
 const split1=simulateTurn(hurt.state,{kind:'recover',mode:'rest',minutes:2}),split2=simulateTurn(split1.state,{kind:'recover',mode:'rest',minutes:2});
 return {checks:{
  agency:parseFreeAction(base,'Атакую').action==='strike'&&parseFreeAction(base,'атакую и бегу').kind==='clarify'&&c(strike).round===1&&JSON.stringify(menu.state)===original,
  pause:c(stop).round===0&&c(stop).player.stamina===100&&!pause.changed&&c(choose).round===0&&c(strike).round===1,
  attack:c(strike).opponent.condition===65&&c(strike).player.condition===81&&c(strike).player.stamina===88,
  defense:c(guard).player.condition>c(strike).player.condition&&c(dodge).player.condition>c(guard).player.condition,
  resources:c(energy).player.energy===25&&parseFreeAction(wrong,'Применяю энергию').kind==='clarify'&&parseFreeAction(capped,'Применяю энергию').kind==='clarify'&&!permittedActions(exhausted.simulation.combat.player,exhausted.simulation.combat.rules).includes('strike'),
  npc:npcCombatChoice(base.simulation.combat.opponent,base.simulation.combat.rules)==='strike'&&npcCombatChoice(retreatFixture.simulation.combat.opponent,retreatFixture.simulation.combat.rules)==='guard'&&c(guard).opponent.stamina===c(dodge).opponent.stamina,
  physiology:!permittedActions(injured.simulation.combat.player,injured.simulation.combat.rules,{player:true}).includes('dodge')&&!permittedActions(injured.simulation.combat.player,injured.simulation.combat.rules,{player:true}).includes('retreat')&&c(strike).player.strain>0,
  outcome:c(win).status==='victory'&&c(loss).status==='defeat'&&c(draw).status==='draw'&&win.checkpointDue.includes('significant combat event'),
  retreat:c(retreat).status==='retreated'&&c(blocked).status==='active'&&c(surrender).status==='surrendered'&&retreat.state.simulation.location===base.simulation.location,
  recovery:c(rest).player.condition===c(hurt).player.condition+4&&c(rest).player.stamina>c(hurt).player.stamina&&c(care).kits===0&&c(care).player.condition>c(rest).player.condition&&secondCare.kind==='clarify'&&JSON.stringify(c(rest))===JSON.stringify(c(split2)),
  memory:records(strike.state.memory).some(r=>r.kind==='combat'&&r.game_time==='День 1 00:02')&&npcContext(strike.state.memory,'n1').some(r=>r.kind==='combat')&&!JSON.stringify(strike.view).includes('durability')&&!JSON.stringify(strike.view).includes('ability'),
  isolation:JSON.stringify(s)===original&&s.memory.significant_turns===0
 }};
}
