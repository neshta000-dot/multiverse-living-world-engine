import {combatFixture} from './combat-diagnostics.js';
import {simulateTurn} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {permittedActions} from './combat.js';
import {records} from './memory.js';
const v=(power=0,reaction=0,durability=0)=>({power,reaction,durability});
export function developmentFixture(){
 const s=combatFixture(),w=s.simulation;
 w.events=[];w.combat.status='surrendered';w.combat.player.ability=null;
 w.progression={lineage:'synthetic',base:v(40,40,20),potential:v(43,45,25),practice:v(),
 tracks:[{id:'strength',name:'силу',stat:'power',location:'a',mentor:'n1',minutes:30,effort:10}],
 techniques:[
 {id:'spark',name:'Искра',mode:'study',system:'aether',power:45,cost:10,location:'a',mentor:'n1',minutes:10,effort:5,required:v(30),lineage:null},
 {id:'private',name:'PRIVATE_SYNTHETIC_GIFT',mode:'awaken',system:'aether',power:50,cost:15,location:'a',mentor:null,minutes:5,effort:5,required:v(30),lineage:'synthetic'},
 {id:'foreign',name:'Чужая техника',mode:'study',system:'foreign',power:20,cost:1,location:'a',mentor:null,minutes:5,effort:1,required:v(),lineage:null}],
 known:[],selected:null,forms:[
 {id:'form',name:'Сияние',mode:'transform',lineage:'synthetic',requires:'spark',bonus:v(10,3,2),location:'a',mentor:null,minutes:2,effort:4,energy:5},
 {id:'evo',name:'Новая ступень',mode:'evolve',lineage:'synthetic',requires:'spark',bonus:v(1,2,1),location:'a',mentor:null,minutes:5,effort:5,energy:0},
 {id:'other',name:'Чужая форма',mode:'transform',lineage:'other',requires:null,bonus:v(1),location:'a',mentor:null,minutes:1,effort:0,energy:0}],
 form:null,evolution:null};
 return s;
}
const w=r=>r.state.simulation;
const act=(s,mode,id)=>simulateTurn(s,{kind:'develop',mode,id});
const reject=(s,mode,id)=>{try{act(s,mode,id);return false}catch{return true}};
export function developmentDiagnostics(){
 const s=developmentFixture(),original=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'});
 const practice=act(s,'practice','strength'),study=act(practice.state,'study','spark'),equip=act(study.state,'equip','spark'),awake=act(equip.state,'awaken','private');
 const evolution=act(equip.state,'evolve','evo'),form=act(evolution.state,'transform','form'),revert=act(form.state,'revert');
 const repeat=act(act(practice.state,'practice','strength').state,'practice','strength');
 const interrupted=developmentFixture();interrupted.simulation.events=[{id:'stop',due:5,text:'Тестовое решение',visibility:'player',kind:'decision',done:false,witnesses:[],options:[{id:'a',text:'A'},{id:'b',text:'B'}]}];
 const stop=act(interrupted,'practice','strength');
 const mentor=developmentFixture();mentor.simulation.routines=[{id:'depart',kind:'depart',npc:'n1',from:'a',to:'b',arrival:'arrival',at:1},{id:'arrival',kind:'arrive',npc:'n1',departure:'depart',at:11}];
 const away=act(mentor,'practice','strength');
 const fight=structuredClone(form.state);fight.simulation.combat.status='active';fight.simulation.combat.player.strain=79;
 const overload=simulateTurn(fight,{kind:'combat',action:'strike'});
 return {checks:{
 practice:w(practice).progression.practice.power===30&&w(practice).combat.player.power===41&&w(practice).minute===30&&w(practice).combat.player.stamina===90,
 potential:w(repeat).combat.player.power===43&&reject(repeat.state,'practice','strength')&&w(form).combat.player.power===43,
 learning:reject(s,'study','spark')&&w(study).progression.known.includes('spark')&&w(study).combat.player.ability===null&&reject(study.state,'study','spark'),
 world:reject(s,'study','foreign')&&reject(s,'transform','other')&&reject(s,'study','fabricated'),
 awakening:reject(s,'awaken','private')&&w(awake).progression.known.includes('private')&&!JSON.stringify(equip.view).includes('PRIVATE_SYNTHETIC_GIFT'),
 equipment:permittedActions(w(equip).combat.player,w(equip).combat.rules).includes('energy')&&w(equip).combat.player.ability.power===45,
 evolution:w(evolution).progression.evolution==='evo'&&w(evolution).combat.player.reaction===42&&reject(evolution.state,'evolve','evo'),
 transformation:w(form).combat.player.reaction===45&&w(form).combat.player.energy===w(evolution).combat.player.energy-5&&w(revert).combat.player.reaction===42&&w(revert).combat.player.energy===w(form).combat.player.energy,
 overload:w(overload).progression.form===null&&w(overload).progression.evolution==='evo'&&w(overload).combat.player.reaction===42,
 interruption:w(stop).minute===5&&w(stop).progression.practice.power===0&&w(stop).combat.player.stamina===100&&w(away).progression.practice.power===0,
 agency:parseFreeAction(s,'Тренирую силу').mode==='practice'&&parseFreeAction(s,'Изучаю Искра').kind==='clarify'&&parseFreeAction(s,'пробуждаю способность').kind==='clarify'&&parseFreeAction(practice.state,'пробуждаю способность').mode==='awaken',
 memory:records(form.state.memory).some(r=>r.kind==='development'&&r.text.includes('Сияние'))&&form.checkpointDue.includes('character development'),
 isolation:JSON.stringify(s)===original&&JSON.stringify(menu.state)===original&&s.memory.significant_turns===0
 }};
}
