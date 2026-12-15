// Integration sandbox only. No real Telegram row, AI binding, network, clock,
// or persistence enters this module. "active" is exclusively an artificial fixture.
import {generateWorld,compileWorld} from './worlds.js';
import {simulateTurn,gameTime} from './simulation.js';
import {parseFreeAction} from './dynamic.js';
import {renderScene} from './narrative.js';
import {newMemory,records,npcContext} from './memory.js';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const check=(v,m)=>{if(!v)throw Error(m)};
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
const copy=structuredClone;
const fixture=(genre,seed=42)=>({storyStatus:'active',story_id:'synthetic-integration',confirmed:true,consentAt:'synthetic',memory:newMemory(),simulation:compileWorld(generateWorld({genre,seed,era:'late',timeline:'canonical'}))});
const total=w=>w.economy.accounts.reduce((n,a)=>n+a.cash,0);
// A disposable versioned envelope to exercise retry and stale-input semantics.
// This is not a D1 transaction or production save format.
function session(state){return {revision:0,accepted:[],state:copy(state)}}
function apply(s,{revision,id,raw}){
 check(s.state.story_id==='synthetic-integration','Not a synthetic session');
 if(s.accepted.includes(id))return {session:s,status:'duplicate'};
 if(revision!==s.revision)return {session:s,status:'stale'};
 const input=parseFreeAction(s.state,raw);
 if(input.kind==='clarify')return {session:s,status:'clarify'};
 const r=simulateTurn(s.state,input,input.kind==='talk'?{npcVariant:0}:{});
 if(!r.changed)return {session:s,status:'paused'};
 return {session:{revision:s.revision+1,accepted:[...s.accepted,id],state:r.state},status:'accepted',scene:renderScene(s.state,r),checkpointDue:r.checkpointDue};
}
async function snapshot(s){
 const payload=JSON.stringify(s);
 return {format:'mlw-synthetic-integration-v1',payload,sha256:await digest(payload)};
}
async function restore(snap){
 check(snap.format==='mlw-synthetic-integration-v1'&&await digest(snap.payload)===snap.sha256,'Snapshot checksum mismatch');
 const s=JSON.parse(snap.payload);
 check(s?.state?.story_id==='synthetic-integration'&&s.revision===s.state.simulation.turn&&s.accepted.length===s.revision&&new Set(s.accepted).size===s.accepted.length,'Invalid synthetic snapshot');
 simulateTurn(s.state,{kind:'menu'});
 const m=s.state.memory,w=s.state.simulation,all=records(m);
 check(w.turn===m.significant_turns&&m.working.game_time===gameTime(w.minute)&&m.working.scene_id===w.location,'Snapshot memory conflict');
 check(new Set(all.map(r=>r.id+'@'+r.version)).size===all.length&&all.every(r=>r.refs.every(id=>all.some(x=>x.id===id)))&&Object.values(m.npc_memory).every(n=>n.known_record_ids.every(id=>all.some(x=>x.id===id))),'Snapshot references invalid');
 return s;
}
export async function integrationDiagnostics(){
 const origin=fixture('fantasy'),initial=JSON.stringify(origin),start=session(origin);
 let s=start,count=0,scenes=[],checkpoint=false;
 const turn=raw=>{
  const r=apply(s,{revision:s.revision,id:'action-'+(++count),raw});
  check(r.status==='accepted','Synthetic action failed: '+raw+' '+r.status);
  s=r.session;scenes.push(r.scene);checkpoint||=r.checkpointDue.includes('12 significant turns');
  return s.state.simulation;
 };
 const initialCash=total(origin.simulation);
 const w=()=>s.state.simulation;
 turn('Осматриваюсь');
 const replay=apply(s,{revision:0,id:'action-1',raw:'Осматриваюсь'});
 const stale=apply(s,{revision:0,id:'new-request',raw:'Жду 1 минуту'});
 const unclear=apply(s,{revision:s.revision,id:'unknown',raw:'Телепортируюсь в другую вселенную'});
 const frozen=simulateTurn(s.state,{kind:'pause'});
 turn('Принимаю задание Помощь мастерской');
 turn('Работаю У мастера');
 const salary=w().economy.accounts[0].cash,rep=w().politics.player.reputation[0]?.value;
 const diplomacy=w().politics.relations[0].pact==='alliance';
 const trust=w().npcs[0].connections.n2.trust;
 turn('Изучаю Импульс');turn('Выбираю технику Импульс');
 const energy=w().combat.player.ability?.system;
 turn('Принимаю форму Резонансная форма');
 const form=w().progression.form,boost=w().combat.player.power;
 turn('Возвращаюсь к обычной форме');
 turn('Говорю '+w().npcs[0].name+': «Можно поговорить?»');
 const spoken=records(s.state.memory).some(r=>r.text==='Слова игрока: Можно поговорить?');
 turn('Исследую окрестности');
 const discovered=w().geography.known.includes('grove'),grove=w().locations.find(x=>x.id==='grove').name,town=w().locations.find(x=>x.id==='town').name;
 turn('Иду в '+grove);
 const stock=w().economy.nodes[0].remaining;
 turn('Добываю Материалы');
 const gathered=w().economy.nodes[0].remaining===stock-2;
 turn('Иду в '+town);turn('Изготавливаю Дорожный комплект');
 const craft=w().economy.accounts[0].items.some(i=>i.id==='kit'&&i.qty===1)&&!w().economy.accounts[0].items.some(i=>i.id==='material');
 const quest=w().storylines.progress[0].outcome==='completed'&&w().npcs[0].relations.trust===4;
 const learned=w().npcs[1].research.known.includes('resonance');
 for(let i=0;i<12;i++)turn('Осматриваюсь');
 const saved=await snapshot(s),loaded=await restore(saved);
 const next={revision:s.revision,id:'roundtrip',raw:'Жду 1 минуту'};
 const same=equal(apply(s,next),apply(loaded,next));
 let corruptRejected=false;try{await restore({...saved,payload:saved.payload+' '})}catch{corruptRejected=true}
 // Explicit authored decision in a disposable clone. It interrupts a valid action.
 const decision=copy(s.state),at=decision.simulation.minute;
 decision.simulation.events.push({id:'synthetic-decision',due:at+1,text:'Тестовый выбор',kind:'decision',visibility:'player',done:false,witnesses:[],options:[{id:'a',text:'Ждать'},{id:'b',text:'Отказаться'}]});
 const stopped=simulateTurn(decision,{kind:'wait',minutes:10}),blocked=simulateTurn(stopped.state,{kind:'observe'}),chosen=simulateTurn(stopped.state,{kind:'choose',option:'a'});
 // Explicitly authored abstract combat fixture after learning, not a live encounter.
 const fight=copy(s.state);fight.simulation.combat.status='active';
 const combat=simulateTurn(fight,{kind:'combat',action:'energy'}),surrender=simulateTurn(combat.state,{kind:'combat',action:'surrender'});
 const rested=simulateTurn(surrender.state,{kind:'recover',mode:'rest',minutes:10});
 // Compare consecutive world events, not turn-dependent memory IDs/counts,
 // across a day split into different numbers of explicit waiting actions.
 let stable=true,privateCycle=true,days=0;
 for(const genre of ['fantasy','modern','science']){
  let a=fixture(genre),b=copy(a);
  for(let d=0;d<3;d++){
   a=simulateTurn(a,{kind:'wait',minutes:1440}).state;
   for(let i=0;i<4;i++)b=simulateTurn(b,{kind:'wait',minutes:360}).state;
   days++;
  }
  const project=x=>{const y=copy(x.simulation);delete y.turn;y.events.sort((a,b)=>a.id.localeCompare(b.id));return y};
  stable&&=equal(project(a),project(b))&&total(a.simulation)===initialCash;
  const pub=simulateTurn(a,{kind:'menu'}).view;
  privateCycle&&=records(a.memory).some(r=>r.visibility==='hidden')&&!records(pub.memory).some(r=>r.visibility==='hidden')&&pub.geography.nature.length===0;
 }
 const all=records(s.state.memory),pub=simulateTurn(s.state,{kind:'menu'}).view;
 const refs=all.every(r=>r.refs.every(i=>all.some(x=>x.id===i)))&&Object.keys(s.state.memory.npc_memory).every(n=>npcContext(s.state.memory,n).length===s.state.memory.npc_memory[n].known_record_ids.length);
 return {checks:{
  world:w().worldDefinition.id===origin.simulation.worldDefinition.id&&energy==='aether',
  input:spoken&&scenes.every(t=>!t.includes('Слова игрока:'))&&unclear.status==='clarify'&&unclear.session===replay.session,
  retries:replay.status==='duplicate'&&stale.status==='stale'&&replay.session===stale.session,
  pause:!frozen.changed&&equal(frozen.state,replay.session.state),
  economy:salary===8&&gathered&&craft&&total(w())===initialCash,
  diplomacy:diplomacy&&rep===2,
  npc:trust>0&&learned&&w().npcs[0].psychology.activeGoal!==null,
  development:form==='focus-form'&&boost>30&&w().progression.form===null&&w().progression.known.includes('pulse'),
  geography:discovered&&w().location==='town'&&pub.geography.known.includes(grove),
  quest:quest&&all.some(r=>r.id.includes('-quest-workshop')&&r.refs.length===1),
  decisions:stopped.state.simulation.minute===at+1&&!blocked.changed&&chosen.state.simulation.pending===null&&chosen.state.simulation.minute===at+1,
  combat:combat.state.simulation.combat.player.energy===fight.simulation.combat.player.energy-8&&surrender.state.simulation.combat.status==='surrendered'&&rested.state.simulation.combat.player.condition>=surrender.state.simulation.combat.player.condition,
  continuity:stable&&days===9,
  memory:checkpoint&&refs&&s.state.memory.significant_turns===s.revision&&s.state.memory.archive.length>0&&s.state.memory.checkpoints.length===0,
  privacy:privateCycle&&records(pub.memory).every(r=>r.visibility==='player'),
  recovery:same&&corruptRejected&&equal(loaded,s),
  isolation:JSON.stringify(origin)===initial&&start.revision===0&&start.state.memory.significant_turns===0
 },turns:s.revision,days};
}
