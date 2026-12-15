// Original procedural worlds. No third-party canon, external network, AI,
// real player state, or story activation. Seeds are reproducible under schema 1.
import {newSocial} from './social.js';
import {refreshGoal} from './psychology.js';
const ok=v=>{if(!v)throw Error('Invalid world definition or compatibility')};
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const keys=(v,a)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===a.length&&a.every(k=>Object.hasOwn(v,k));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const find=(a,k)=>a.find(x=>x.id===k);
const genreNames={fantasy:'Фэнтези',science:'Научная фантастика',modern:'Современный мир'};
export const WORLD_GENRES=Object.freeze(Object.keys(genreNames));
const roots=['Эльвар','Норель','Арвена','Вейран','Лиора','Тарвель','Орвис','Мейрон'];
const endings=['-Соль','-Лун','-Рей','-Вест','-Даль','-Вэр','-Фер','-Тир'];
const vector=(power=0,reaction=0,durability=0)=>({power,reaction,durability});
function rng(seed){let x=seed>>>0;return n=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return Math.floor(x/4294967296*n)}}
export function generateWorld(spec){
 ok(keys(spec,['seed','genre','era','timeline'])&&int(spec.seed,0,4294967295)&&WORLD_GENRES.includes(spec.genre)&&['early','late'].includes(spec.era)&&['canonical','alternate'].includes(spec.timeline));
 const pick=rng(spec.seed),name=roots[pick(roots.length)]+endings[pick(endings.length)]+' '+spec.seed.toString(36).toUpperCase();
 const g=spec.genre,late=spec.era==='late',alt=spec.timeline==='alternate',energy=g==='fantasy'?'aether':g==='science'&&late?'flux':null;
 const cap=energy?35+pick(21):0;
 const lineage=g==='fantasy'?'lumin':g==='science'?'orbital':'human';
 const peoples=[{id:'human',name:'Люди',maxStat:70,culture:'Обмен ремеслом и местное самоуправление'},...(lineage==='human'?[]:[{id:lineage,name:g==='fantasy'?'Люминары':'Орбитальные поселенцы',maxStat:80,culture:g==='fantasy'?'Школы природного резонанса':'Технические общины'}])];
 const material=g==='science'?'Сплав':g==='modern'?'Ткань':'Волокно';
 const items=[{id:'material',name:material,weight:1,price:4+pick(5),slot:null,maxCondition:null},{id:'tool',name:'Ремесленный инструмент',weight:2,price:20,slot:'tool',maxCondition:20},{id:'kit',name:'Дорожный комплект',weight:2,price:15,slot:null,maxCondition:null},...(energy?[{id:'focus',name:g==='fantasy'?'Резонатор':'Полевой модуль',weight:2,price:30,slot:null,maxCondition:null}]:[])];
 const techniques=energy?[{id:'pulse',name:'Импульс',system:energy,power:Math.min(25,cap),cost:8,control:0,lineage:null},{id:'screen',name:'Контур',system:energy,power:Math.min(30,cap),cost:10,control:0,lineage:null},{id:'resonance',name:'Резонанс',system:energy,power:cap,cost:15,control:10,lineage:lineage}]:[];
 const history=[{id:'founding',year:0,text:'Основаны два поселения и общий путь обмена.'},{id:'first-council',year:12,text:'Общины созвали первый совет.'},...(late?[{id:'accord',year:40,text:alt?'Переговоры завершились без договора.':'Общины заключили договор обмена.'},{id:'school',year:60,text:energy?'Открыта школа изучения '+(g==='fantasy'?'эфира.':'полевых технологий.'):'Открыто ремесленное училище.'}]:[])];
 const places=[{id:'town',name:'Город '+roots[pick(roots.length)],region:'low',terrain:'Равнина',kind:'city'},{id:'port',name:'Поселение '+roots[pick(roots.length)],region:'coast',terrain:'Берег',kind:'village'},{id:'grove',name:'Долина '+roots[pick(roots.length)],region:'low',terrain:'Лесная долина',kind:'wild'}];
 const distance=8+pick(9),walk=10+pick(10);
 return {schema:1,spec:structuredClone(spec),id:'original-'+spec.genre+'-'+spec.seed.toString(36)+'-'+spec.era+'-'+spec.timeline,name,genre:genreNames[g],year:late?80:20,
  laws:{energy,energyCap:cap,crossWorld:false,physical:'Обычная причинность, локальное перемещение и конечные материальные ресурсы',technology:late?'Развитое местное ремесло и связь':'Локальное ремесло и наземный транспорт',magic:g==='fantasy'?'Только описанная энергия эфира':'Магия не предусмотрена',maxStat:80},
  peoples,items,techniques,history,places,distance,walk,materialStock:8+pick(10),initialTreaty:late&&!alt?'trade':'none',
  cultures:[{id:'council',name:'Городской совет',custom:'Открытый обмен и договоры'},{id:'harbor',name:'Береговая община',custom:'Самостоятельное управление запасами'}]};
}
export function worldFromId(value){
 if(typeof value!=='string')return null;
 const m=/^original-(fantasy|science|modern)-([0-9a-z]{1,7})-(early|late)-(canonical|alternate)$/.exec(value);
 if(!m)return null;
 const seed=parseInt(m[2],36);if(!int(seed,0,4294967295))return null;
 const w=generateWorld({seed,genre:m[1],era:m[3],timeline:m[4]});
 return w.id===value?w:null;
}
function assertDefinition(world){ok(world&&equal(world,generateWorld(world.spec)));return world}
export function reviewWorldCompatibility(world,request){
 // Named external settings never become verified canon by choosing a similar genre.
 if(!world)return {status:'unverified',issues:['Внешний канон не подтверждён источником.'],questions:[]};
 assertDefinition(world);
 if(!keys(request,['worldId','era','timeline','lineage','energy','abilities','equipment','crossWorld','facts'])||typeof request.worldId!=='string'||typeof request.lineage!=='string'||!(request.energy===null||typeof request.energy==='string')||typeof request.crossWorld!=='boolean'||!Array.isArray(request.abilities)||!Array.isArray(request.equipment)||!Array.isArray(request.facts)||[request.abilities,request.equipment,request.facts].some(a=>a.length>32))return {status:'blocked',issues:['Неполные или неверные данные совместимости.'],questions:[]};
 const issues=[],questions=[];
 if(request.worldId!==world.id)return {status:'unverified',issues:['Канон указанного мира не подтверждён.'],questions:[]};
 if(request.era!==world.spec.era||request.timeline!==world.spec.timeline)issues.push('Эпоха или временная линия не совпадает с пакетом.');
 if(!find(world.peoples,request.lineage))issues.push('Происхождение отсутствует в этом мире.');
 if(request.crossWorld)issues.push('Переходы между мирами после появления запрещены.');
 if(request.energy!==null&&request.energy!==world.laws.energy)issues.push('Энергия несовместима с законами мира.');
 if(new Set(request.abilities).size!==request.abilities.length||new Set(request.equipment).size!==request.equipment.length)issues.push('Повторяющиеся идентификаторы.');
 for(const k of request.abilities){const a=find(world.techniques,k);if(!a||a.system!==request.energy||a.lineage!==null&&a.lineage!==request.lineage)issues.push('Способность отсутствует или несовместима.');}
 if(request.equipment.some(k=>!find(world.items,k)))issues.push('Предмет недоступен в выбранной эпохе.');
 for(const fact of request.facts){const f=fact&&find(world.history,fact.id);if(!keys(fact,['id','text'])||!f||f.text!==fact.text)issues.push('Историческое утверждение не соответствует выбранной линии.');}
 if(request.abilities.length||request.equipment.length)questions.push('Происхождение, владение и получение заявленных способностей и предметов требуют отдельного подтверждения. Ничего не назначено.');
 return {status:issues.length?'blocked':questions.length?'needs_confirmation':'compatible',issues:[...new Set(issues)],questions};
}
export function worldPreview(world){
 assertDefinition(world);
 return {name:world.name,id:world.id,genre:world.genre,era:world.spec.era==='early'?'Ранняя':'Поздняя',timeline:world.spec.timeline==='canonical'?'Основная оригинальная':'Альтернативная оригинальная',year:world.year,energy:world.laws.energy??'Нет',energyCap:world.laws.energyCap,physical:world.laws.physical,technology:world.laws.technology,peoples:world.peoples.map(p=>p.name),cultures:world.cultures.map(c=>c.name),history:world.history.map(h=>h.year+' · '+h.text),locations:world.places.filter(p=>p.kind!=='wild').map(p=>p.name)};
}
const fighter=(stats,energy)=>({...stats,condition:100,stamina:100,energy:energy?40:0,strain:0,regen:1,ability:null,style:'balanced'});
const acc=(owner,cash,items=[])=>({owner,cash,items,capacity:50,equipped:{tool:null,weapon:null,armor:null,clothing:null}});
const stock=(id,qty,condition=null)=>({id,qty,condition});
const mode=(kind,minutes,closed=[],slow=[])=>({kind,minutes,closed,slow});
// Pure adapter for an explicitly synthetic character. It returns only a world
// state, never an active story or saved player row.
export function compileWorld(world,lineage='human'){
 assertDefinition(world);const people=find(world.peoples,lineage);ok(people);
 const {laws}=world,energy=laws.energy,cap=laws.energyCap,walk=world.walk;
 const locations=world.places.map(p=>({id:p.id,name:p.name}));
 const routes=[{from:'town',to:'port',minutes:walk},{from:'port',to:'town',minutes:walk},{from:'town',to:'grove',minutes:walk+5},{from:'grove',to:'town',minutes:walk+5}];
 const makeNpc=(id,name,location,goal,age)=>{
  const n={id,name,location,temperament:id==='n1'?'outgoing':'reserved',goals:[goal,'rest'],relations:{trust:0},social:newSocial(age,[]),psychology:{fatigue:0,socialNeed:0,stress:0,sociability:30,persistence:70,caution:30,goals:[{id:goal,mode:'work',base:800},{id:'rest',mode:'rest',base:0}],activeGoal:goal}};
  refreshGoal(n);return n;
 };
 const npcs=[makeNpc('n1','Мастер '+world.name.split(' ')[0],'town','craft',32),makeNpc('n2','Посланник берега','town',energy?'learn':'trade',29)];
 const tech=world.techniques.map(t=>({id:t.id,name:t.name,mode:'study',system:t.system,power:t.power,cost:t.cost,location:'town',mentor:'n1',minutes:10,effort:4,required:vector(t.control),lineage:t.lineage}));
 const base=vector(30,30,20),potential=vector(people.maxStat,people.maxStat,people.maxStat);
 const economy={currency:'жетоны',catalog:structuredClone(world.items),accounts:[acc('player',0),acc('n1',100,[stock('material',8),stock('tool',1,20)]),acc('n2',60)],nodes:[{id:'fiber',name:'Материалы',location:'grove',owner:null,item:'material',remaining:world.materialStock,yield:2,minutes:5,tool:null,wear:0}],recipes:[{id:'kit',name:'Дорожный комплект',location:'town',property:null,inputs:[{id:'material',qty:2}],output:'kit',qty:1,minutes:5,tool:null,wear:0}],jobs:[{id:'work',name:'У мастера',location:'town',employer:'n1',minutes:5,pay:8}],markets:[{id:'market',name:'Мастера',location:'town',merchant:'n1',offers:[{item:'material',target:8}]}],properties:[],sessions:[]};
 const climate=(temperature,pattern)=>({temperature,pattern});
 const geography={calendar:{offset:0,weatherMinutes:360,seasons:[{name:'Тёплый сезон',days:90,sunrise:360,sunset:1140},{name:'Холодный сезон',days:90,sunrise:480,sunset:960}]},regions:[{id:'low',name:'Внутренние земли',phase:0,climate:[climate(18,['clear','rain','storm']),climate(0,['snow','clear'])]},{id:'coast',name:'Побережье',phase:0,climate:[climate(15,['clear','fog','rain']),climate(3,['rain','fog'])]}],sites:world.places.map(p=>({location:p.id,region:p.region,terrain:p.terrain,kind:p.kind})),links:routes.map(r=>({from:r.from,to:r.to,distance:world.distance+(r.to==='grove'||r.from==='grove'?4:0),discoverable:true,modes:[mode('walk',r.minutes,['storm'],['rain']),...(r.to==='grove'||r.from==='grove'?[]:[mode('ride',Math.ceil(r.minutes/2),['storm'])])]})),known:['town','port'],species:[{id:'flora',name:'Луговые растения',location:'grove',kind:'flora',observable:true,population:12,capacity:20,growth:2,stress:['snow']},{id:'fauna',name:'Долинные птицы',location:'grove',kind:'fauna',observable:true,population:8,capacity:15,growth:1,stress:['storm']}],renewables:[{node:'fiber',capacity:world.materialStock+4,growth:2,closed:['storm'],stress:['snow']}]};
 const politics={factions:world.cultures.map((c,i)=>({id:i?'f2':'f1',name:c.name,public:true,kind:'guild',goal:'cooperate',supplies:30,need:5,leader:i?'n2':'n1',members:[i?'n2':'n1']})),relations:[{a:'f1',b:'f2',trustAB:world.initialTreaty==='trade'?25:5,trustBA:world.initialTreaty==='trade'?25:5,pact:world.initialTreaty,embargoA:false,embargoB:false}],territories:[{location:'town',controller:'f1',policy:'open',minRep:0},{location:'port',controller:'f2',policy:'open',minRep:0},{location:'grove',controller:null,policy:'open',minRep:0}],agenda:[{id:'council',kind:'talks',location:'town',at:2,a:'f1',b:'f2'},{id:'news',kind:'news',location:'port',at:5,source:'council'}],player:{member:null,reputation:[],permits:[]},bulletins:[]};
 const combat={rules:{energySystem:energy,maxEnergyPower:cap,safeLocations:['town','port']},player:fighter(base,energy),opponent:fighter(vector(25,25,15),energy),opponentId:'n2',status:'surrendered',round:0,kits:0};
 const progression={lineage,base,potential,practice:vector(),tracks:[{id:'strength',name:'силу',stat:'power',location:'town',mentor:'n1',minutes:30,effort:8}],techniques:tech,known:[],selected:null,forms:energy?[{id:'focus-form',name:'Резонансная форма',mode:'transform',lineage:null,requires:'pulse',bonus:vector(3,4,2),location:'town',mentor:null,minutes:2,effort:4,energy:5}]:[],form:null,evolution:null};
 const research={system:energy,maxPower:cap,labs:energy?['town']:[],catalog:structuredClone(world.techniques),minutes:10,effort:4,requiredControl:10};
 const routines=[{id:'meeting',kind:'meet',npc:'n1',other:'n2',location:'town',at:3,socialKind:'cooperate'},{id:'activity',kind:'activity',npc:'n1',location:'town',at:4,goal:'craft',activity:'занимается ремеслом'}];
 if(energy){npcs[1].research={lineage:world.peoples.at(-1).id,talent:2,potential:cap,control:10,goal:'learn',known:['pulse'],created:[],session:null};routines.push({id:'research-start',kind:'researchStart',npc:'n2',location:'town',at:6,finish:'research-end'},{id:'research-end',kind:'researchFinish',npc:'n2',location:'town',at:16,start:'research-start'});}
 else routines.push({id:'travel-start',kind:'depart',npc:'n2',from:'town',to:'port',arrival:'travel-end',at:6},{id:'travel-end',kind:'arrive',npc:'n2',departure:'travel-start',at:6+walk});
 const lines=[{id:'workshop',title:'Помощь мастерской',location:'town',npc:'n1',goal:'craft',public:true,timeline:'both',at:1,until:35,after:40,chance:100,gates:[{kind:'stock',node:'fiber',below:world.materialStock+1}],task:{kind:'work',location:'town',job:'work'},trustReward:4}];
 const storylines={seed:world.spec.seed,timeline:world.spec.timeline,lines,progress:lines.map(l=>({id:l.id,phase:'dormant',known:null,outcome:null}))};
 return {schema:1,minute:0,turn:0,location:'town',pending:null,locations,routes,npcs,events:[],worldDefinition:structuredClone(world),geography,politics,economy,combat,progression,research,routines,storylines};
}
export function validateWorldRules(w){
 if(w.worldDefinition===undefined)return;
 const d=assertDefinition(w.worldDefinition),lineage=w.progression?.lineage;
 const blueprint=compileWorld(d,lineage);
 const staticParts=[['locations',w.locations,blueprint.locations],['routes',w.routes,blueprint.routes],['combat rules',w.combat?.rules,blueprint.combat.rules],['geography calendar',w.geography?.calendar,blueprint.geography.calendar],['geography regions',w.geography?.regions,blueprint.geography.regions],['geography sites',w.geography?.sites,blueprint.geography.sites],['geography links',w.geography?.links,blueprint.geography.links],['item catalog',w.economy?.catalog,blueprint.economy.catalog],['recipes',w.economy?.recipes,blueprint.economy.recipes],['jobs',w.economy?.jobs,blueprint.economy.jobs],['research',w.research,blueprint.research],['tracks',w.progression?.tracks,blueprint.progression.tracks],['forms',w.progression?.forms,blueprint.progression.forms],['base',w.progression?.base,blueprint.progression.base],['potential',w.progression?.potential,blueprint.progression.potential],['techniques',w.progression?.techniques?.filter(t=>!t.id.startsWith('mix-')),blueprint.progression.techniques],['storylines',w.storylines?.lines,blueprint.storylines.lines],['routines',w.routines,blueprint.routines],['agenda',w.politics?.agenda,blueprint.politics.agenda]];
 ok(staticParts.every(([,a,b])=>equal(a,b))&&w.storylines.timeline===d.spec.timeline&&w.storylines.seed===d.spec.seed);
 ok(w.npcs.length===blueprint.npcs.length&&w.npcs.every((n,i)=>n.id===blueprint.npcs[i].id&&n.name===blueprint.npcs[i].name&&equal(n.goals,blueprint.npcs[i].goals)));
 ok(w.politics.factions.length===blueprint.politics.factions.length&&w.politics.factions.every((f,i)=>['id','name','public','kind','goal','leader'].every(k=>f[k]===blueprint.politics.factions[i][k])));
 for(const f of [w.combat.player,w.combat.opponent]){
  ok(!f.ability||f.ability.system===d.laws.energy&&f.ability.power<=d.laws.energyCap);
  ok(d.laws.energy!==null||f.energy===0);
  ok(['power','reaction','durability'].every(k=>f[k]<=d.laws.maxStat));
 }
}
