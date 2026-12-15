import {generateWorld,compileWorld,reviewWorldCompatibility,worldPreview,worldFromId} from './worlds.js';
import {simulateTurn} from './simulation.js';
import {newMemory,records} from './memory.js';
import {preflight} from './preflight.js';
import {permittedActions} from './combat.js';
const make=(genre='fantasy',era='late',timeline='canonical',seed=42)=>generateWorld({seed,genre,era,timeline});
const testState=(world,lineage='human')=>({storyStatus:'active',story_id:'synthetic-world',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(world,lineage)});
const review=(world,extra={})=>reviewWorldCompatibility(world,{worldId:world.id,era:world.spec.era,timeline:world.spec.timeline,lineage:'human',energy:null,abilities:[],equipment:[],crossWorld:false,facts:[],...extra});
const w=r=>r.state.simulation,step=(s,minutes)=>simulateTurn(s,{kind:'wait',minutes});
const reject=f=>{try{f();return false}catch{return true}};
export function worldDiagnostics(){
 const d=make(),early=make('science','early'),late=make('science','late'),modern=make('modern'),alt=make('fantasy','late','alternate');
 const original=JSON.stringify(d),s=testState(d),initial=JSON.stringify(s),menu=simulateTurn(s,{kind:'menu'});
 const other=make('fantasy','late','canonical',43);
 const opened=step(s,1),accepted=simulateTurn(opened.state,{kind:'storyline',mode:'accept',id:'workshop'}),worked=simulateTurn(accepted.state,{kind:'economy',mode:'work',id:'work'});
 const bought=simulateTurn(worked.state,{kind:'economy',mode:'buy',id:'market',item:'material',qty:1});
 const studied=simulateTurn(worked.state,{kind:'develop',mode:'study',id:'pulse'}),equipped=simulateTurn(studied.state,{kind:'develop',mode:'equip',id:'pulse'});
 const end=step(equipped.state,40-w(equipped).minute),split=step(step(equipped.state,5).state,35-w(equipped).minute);
 const explored=simulateTurn(s,{kind:'explore'}),travel=simulateTurn(explored.state,{kind:'move',destination:'grove'}),gathered=simulateTurn(travel.state,{kind:'economy',mode:'gather',id:'fiber'});
 const mundane=step(testState(modern),50),earlier=step(testState(early),50),later=step(testState(late),50);
 const falsified=structuredClone(s);falsified.simulation.worldDefinition.laws.crossWorld=true;
 const injected=structuredClone(s);injected.simulation.combat.rules.maxEnergyPower=100;
 const foreign=structuredClone(s);foreign.simulation.progression.techniques[0].system='foreign';
 const history=alt.history.find(x=>x.id==='accord'),profile=['Test | 27 |\nРаса: human',d.id,null,'Энергия: foreign',null,null,null,null];
 return {checks:{
 generation:JSON.stringify(make())===original&&worldFromId(d.id)?.id===d.id&&other.id!==d.id&&JSON.stringify(other)!==original&&worldPreview(d).name===d.name,
 genres:d.laws.energy==='aether'&&late.laws.energy==='flux'&&modern.laws.energy===null&&modern.techniques.length===0,
 eras:early.laws.energy===null&&late.items.some(x=>x.id==='focus')&&!early.items.some(x=>x.id==='focus')&&early.history.length<late.history.length,
 cultures:d.peoples.length===2&&d.cultures.length===2&&d.places.length===3&&w(menu).npcs.length===2&&review(d,{lineage:'lumin'}).status==='compatible',
 timelines:d.history.find(x=>x.id==='accord').text!==history.text&&d.initialTreaty==='trade'&&alt.initialTreaty==='none'&&review(d,{facts:[{id:history.id,text:history.text}]}).status==='blocked'&&review(alt,{facts:[{id:history.id,text:history.text}]}).status==='compatible',
 energy:review(modern,{energy:'aether',abilities:['pulse']}).status==='blocked'&&review(early,{equipment:['focus']}).status==='blocked'&&review(d,{energy:'aether',abilities:['pulse'],equipment:['focus']}).status==='needs_confirmation',
 compatibility:review(d).status==='compatible'&&review(d,{lineage:'unknown'}).status==='blocked'&&review(d,{crossWorld:true}).status==='blocked'&&review(d,{era:'early'}).status==='blocked'&&review(d,{energy:'aether',abilities:['resonance']}).status==='blocked'&&preflight(profile).generatedReview.status==='blocked',
 canon:reviewWorldCompatibility(null,{}).status==='unverified'&&review(d,{worldId:'external-canon'}).status==='unverified'&&worldFromId('external-canon')===null,
 noGrants:w(menu).progression.known.length===0&&w(menu).combat.player.ability===null&&w(menu).economy.accounts[0].items.length===0&&w(menu).economy.accounts[0].cash===0,
 geography:w(gathered).location==='grove'&&w(gathered).economy.nodes[0].remaining===d.materialStock-2&&gathered.view.geography.nature.length===2,
 subsystems:w(worked).economy.accounts[0].cash===8&&w(bought).economy.accounts[0].items[0].id==='material'&&w(worked).politics.relations[0].pact==='alliance'&&w(worked).npcs[0].connections.n2.trust>0&&w(worked).politics.player.reputation[0].value===2&&w(mundane).npcs[1].location==='port',
 development:w(equipped).combat.player.ability.system==='aether'&&permittedActions(w(equipped).combat.player,w(equipped).combat.rules).includes('energy')&&w(end).npcs[1].research.known.includes('resonance')&&w(earlier).research.catalog.length===0&&w(later).npcs[1].research.known.includes('resonance')&&!permittedActions(w(mundane).combat.player,w(mundane).combat.rules).includes('energy'),
 story:w(end).storylines.progress[0].outcome==='completed'&&w(end).npcs[0].relations.trust===4&&records(end.state.memory).some(r=>r.id.includes('-quest-workshop'))&&JSON.stringify(w(end).storylines)===JSON.stringify(w(split).storylines),
 integrity:reject(()=>simulateTurn(falsified,{kind:'menu'}))&&reject(()=>simulateTurn(injected,{kind:'menu'}))&&reject(()=>simulateTurn(foreign,{kind:'menu'}))&&reject(()=>generateWorld({seed:42,genre:'unknown',era:'early',timeline:'canonical'})),
 isolation:JSON.stringify(d)===original&&JSON.stringify(s)===initial&&JSON.stringify(menu.state)===initial&&s.memory.significant_turns===0
 }};
}
