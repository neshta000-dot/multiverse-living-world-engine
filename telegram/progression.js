import {composeTechnique} from './research.js';
// Authored fictional setting rules. No automatic grants, XP, or live story activation.
const stats=['power','reaction','durability'];
const ok=x=>{if(!x)throw Error('Invalid development state or action')};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(x)&&!['__proto__','prototype','constructor'].includes(x);
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const vector=(o,min,max)=>keys(o,stats)&&stats.every(k=>int(o[k],min,max));
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=80&&!/[\r\n]/.test(x);
const unique=a=>new Set(a).size===a.length;
const find=(a,id)=>a.find(x=>x.id===id);
const compatible=(w,t)=>!!t&&t.system===w.combat.rules.energySystem&&t.power<=w.combat.rules.maxEnergyPower;
function allowedLineage(p,f){return f.lineage===null||f.lineage===p.lineage}
function derived(w){
 const p=w.progression,form=find(p.forms,p.form),evolution=find(p.forms,p.evolution);
 const result=Object.fromEntries(stats.map(k=>[k,Math.min(p.potential[k],p.base[k]+Math.floor(p.practice[k]/30)+(form?.bonus[k]??0)+(evolution?.bonus[k]??0))]));
 const t=find(p.techniques,p.selected);
 return {...result,ability:t?{system:t.system,power:t.power,cost:t.cost}:null};
}
function playerCombinations(w){
 const p=w.progression,r=w.research;if(!p||!r?.system)return [];
 const sources=p.techniques.filter(t=>p.known.includes(t.id)&&!t.id.startsWith('mix-')),out=[];
 for(let i=0;i<sources.length;i++)for(let j=i+1;j<sources.length;j++){
  const a=sources[i],b=sources[j],t=composeTechnique(a,b,r.system,r.maxPower);if(!t)continue;
  out.push({ ...t,mode:'study',location:r.labs[0],mentor:null,minutes:r.minutes,effort:r.effort,required:Object.fromEntries(stats.map(k=>[k,Math.max(a.required[k],b.required[k])])),lineage:p.lineage});
 }
 return out;
}
function researchControl(p){return Math.min(100,Math.floor(stats.reduce((sum,k)=>sum+p.practice[k],0)/30)*5)}
export function syncDevelopment(w){Object.assign(w.combat.player,derived(w))}
export function validateDevelopment(w){
 const p=w.progression;if(p===undefined)return;
 ok(w.combat&&keys(p,['lineage','base','potential','practice','tracks','techniques','known','selected','forms','form','evolution']));
 ok(id(p.lineage)&&vector(p.base,0,100)&&vector(p.potential,0,100)&&vector(p.practice,0,3000)&&stats.every(k=>p.base[k]<=p.potential[k]&&p.practice[k]<=30*(p.potential[k]-p.base[k])));
 ok([p.tracks,p.techniques,p.forms,p.known].every(a=>Array.isArray(a)&&a.length<=100));
 const validPlace=x=>w.locations.some(l=>l.id===x.location)&&(x.mentor===null||w.npcs.some(n=>n.id===x.mentor))&&int(x.minutes,1,1440)&&int(x.effort,0,100);
 ok(p.tracks.every(t=>keys(t,['id','name','stat','location','mentor','minutes','effort'])&&id(t.id)&&name(t.name)&&stats.includes(t.stat)&&validPlace(t)));
 ok(p.techniques.every(t=>keys(t,['id','name','mode','system','power','cost','location','mentor','minutes','effort','required','lineage'])&&id(t.id)&&name(t.name)&&['study','awaken'].includes(t.mode)&&id(t.system)&&int(t.power,1,100)&&int(t.cost,1,100)&&validPlace(t)&&vector(t.required,0,3000)&&(t.lineage===null||id(t.lineage))));
 ok(p.forms.every(f=>keys(f,['id','name','mode','lineage','requires','bonus','location','mentor','minutes','effort','energy'])&&id(f.id)&&name(f.name)&&['transform','evolve'].includes(f.mode)&&(f.lineage===null||id(f.lineage))&&(f.requires===null||!!find(p.techniques,f.requires))&&vector(f.bonus,0,100)&&validPlace(f)&&int(f.energy,0,100)));
 ok(unique([...p.tracks,...p.techniques,...p.forms].map(x=>x.id))&&unique(p.known)&&p.known.every(k=>{const t=find(p.techniques,k);return compatible(w,t)&&allowedLineage(p,t)&&stats.every(s=>p.practice[s]>=t.required[s])}));
 ok(p.techniques.filter(t=>t.id.startsWith('mix-')).every(t=>p.known.includes(t.id)&&researchControl(p)>=w.research?.requiredControl&&playerCombinations(w).some(c=>Object.keys(c).every(k=>k==='required'?stats.every(stat=>c.required[stat]===t.required[stat]):c[k]===t[k]))));
 ok(p.selected===null||p.known.includes(p.selected));
 for(const [k,mode] of [['form','transform'],['evolution','evolve']]){
  if(p[k]===null)continue;
  const f=find(p.forms,p[k]);ok(f&&f.mode===mode&&allowedLineage(p,f)&&(f.requires===null||p.known.includes(f.requires))&&(!f.energy||w.combat.rules.energySystem!==null));
 }
 const d=derived(w),fighter=w.combat.player;
 ok(!p.form||fighter.condition>0&&fighter.strain<80);
 ok(stats.every(k=>d[k]===fighter[k])&&(d.ability===null?fighter.ability===null:!!fighter.ability&&['system','power','cost'].every(k=>d.ability[k]===fighter.ability[k])));
}
export function mentorAvailable(w,plan){return plan.mentor===null||w.npcs.some(n=>n.id===plan.mentor&&n.location===w.location&&!n.transit)}
export function developmentPlan(w,input){
 const p=w.progression,f=w.combat?.player;ok(p&&f&&w.combat.status!=='active'&&f.condition>0);
 let item;
 if(input.mode==='revert'){ok(p.form!==null);return {mode:'revert',id:p.form,minutes:1,mentor:null,effort:0,energy:0}}
 ok(f.condition>20&&f.strain<80);
 if(input.mode==='equip'){ok(p.known.includes(input.id)&&p.selected!==input.id);return {mode:'equip',id:input.id,minutes:1,mentor:null,effort:0,energy:0}}
 if(input.mode==='invent'){
  const r=w.research;item=playerCombinations(w).find(t=>t.id===input.id);
  ok(item&&r.labs.includes(w.location)&&p.techniques.length<100&&!p.techniques.some(t=>t.id===item.id)&&![...p.tracks,...p.forms].some(t=>t.id===item.id)&&researchControl(p)>=Math.ceil(r.requiredControl/2));
  const energy=Math.ceil(item.cost/2);
  ok(f.energy>=energy&&f.stamina>=item.effort&&f.strain+Math.ceil(item.effort/2)<80);
  return {mode:'invent',id:item.id,minutes:item.minutes,mentor:null,effort:item.effort,energy,technique:item,success:researchControl(p)>=r.requiredControl};
 }
 if(input.mode==='practice'){item=find(p.tracks,input.id);ok(item&&p.practice[item.stat]<30*(p.potential[item.stat]-p.base[item.stat]))}
 else if(['study','awaken'].includes(input.mode)){item=find(p.techniques,input.id);ok(item&&item.mode===input.mode&&!p.known.includes(item.id)&&compatible(w,item)&&allowedLineage(p,item)&&stats.every(k=>p.practice[k]>=item.required[k]))}
 else if(['transform','evolve'].includes(input.mode)){item=find(p.forms,input.id);ok(item&&item.mode===input.mode&&allowedLineage(p,item)&&(item.requires===null||p.known.includes(item.requires))&&(input.mode==='transform'?p.form===null:p.evolution===null&&p.form===null)&&(!item.energy||w.combat.rules.energySystem!==null))}
 else ok(false);
 ok(item.location===w.location&&mentorAvailable(w,item)&&f.stamina>=item.effort&&f.energy>=(item.energy??0)&&f.strain+Math.ceil(item.effort/2)<80);
 return {...item,mode:input.mode,energy:item.energy??0};
}
export function completeDevelopment(w,plan){
 const p=w.progression,f=w.combat.player;
 f.stamina-=plan.effort;f.energy-=plan.energy;f.strain+=Math.ceil(plan.effort/2);
 let text;
 switch(plan.mode){
 case 'invent':
  if(plan.success){p.techniques.push(plan.technique);p.known.push(plan.id);text='Создана техника: '+plan.technique.name;}
  else text='Исследование не завершилось созданием техники: недостаточно контроля';
  break;
 case 'practice':p.practice[plan.stat]=Math.min(30*(p.potential[plan.stat]-p.base[plan.stat]),p.practice[plan.stat]+plan.minutes);text='Завершена практика: '+plan.name;break;
 case 'study':case 'awaken':p.known.push(plan.id);text=(plan.mode==='study'?'Освоена техника: ':'Пробуждена способность: ')+plan.name;break;
 case 'equip':p.selected=plan.id;text='Выбрана освоенная техника: '+find(p.techniques,plan.id).name;break;
 case 'transform':p.form=plan.id;text='Принята форма: '+plan.name;break;
 case 'evolve':p.evolution=plan.id;text='Завершена эволюция: '+plan.name;break;
 case 'revert':p.form=null;text='Возвращение к обычной форме.';break;
 }
 syncDevelopment(w);return text+'.';
}
export function settleDevelopment(w){
 const p=w.progression,f=w.combat?.player;
 if(p?.form&&(f.condition===0||f.strain>=80)){p.form=null;syncDevelopment(w);return 'Трансформация прекратилась из-за условной перегрузки или потери боеспособности.'}
 return null;
}
export function developmentPublic(w){
 const p=w.progression;if(!p)return null;
 const d=derived(w);
 return {attributes:Object.fromEntries(stats.map(k=>[k,d[k]])),known:p.known.map(k=>find(p.techniques,k).name),selected:find(p.techniques,p.selected)?.name??null,form:find(p.forms,p.form)?.name??null,evolution:find(p.forms,p.evolution)?.name??null};
}
const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
export function parseDevelopment(w,t){
 const invention=/^создаю технику (.+) \+ (.+)$/.exec(t);
 const match=/^(тренирую|изучаю|выбираю технику|принимаю форму|эволюционирую) (.+)$/.exec(t);
 const p=w.progression;
 if(!invention&&!match&&t!=='пробуждаю способность'&&t!=='возвращаюсь к обычной форме')return null;
 const bad={kind:'clarify',reason:'Развитие пока недоступно или действие требует уточнения.'};
 if(!p)return bad;
 const candidate=(mode,item)=>({kind:'develop',mode,id:item?.id});
 let options=[];
 if(invention){
  const source=name=>p.techniques.filter(t=>p.known.includes(t.id)&&norm(t.name)===name);
  const a=source(invention[1]),b=source(invention[2]);
  if(a.length!==1||b.length!==1)return bad;
  const t=composeTechnique(a[0],b[0],w.research?.system,w.research?.maxPower);
  if(!t)return bad;options=[candidate('invent',t)];
 }else if(t==='возвращаюсь к обычной форме')options=[candidate('revert')];
 else if(t==='пробуждаю способность')options=p.techniques.filter(x=>x.mode==='awaken').map(x=>candidate('awaken',x));
 else{
  const mode={'тренирую':'practice','изучаю':'study','выбираю технику':'equip','принимаю форму':'transform','эволюционирую':'evolve'}[match[1]];
  const items=mode==='practice'?p.tracks:mode==='study'?p.techniques.filter(x=>x.mode==='study'):mode==='equip'?p.techniques.filter(x=>p.known.includes(x.id)):p.forms.filter(x=>x.mode===mode);
  options=items.filter(x=>norm(x.name)===match[2]).map(x=>candidate(mode,x));
 }
 options=options.filter(x=>{try{developmentPlan(w,x);return true}catch{return false}});
 return options.length===1?options[0]:bad;
}
