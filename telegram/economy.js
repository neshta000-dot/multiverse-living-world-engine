import {gatheringAllowed} from './geography.js';
import {canPoliticalTrade} from './politics.js';
// Fictional finite economy. Whole units; no real money or transactions.
const ok=v=>{if(!v)throw Error('Invalid economy state or action')};
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(x)&&!['__proto__','prototype','constructor'].includes(x);
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=80&&!/[\r\n]/.test(x);
const keys=(x,a)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const unique=a=>new Set(a).size===a.length;
const find=(a,id)=>a.find(x=>x.id===id);
const slots=['tool','weapon','clothing','armor'];
const actor=(w,a)=>a==='player'?{location:w.location,transit:null}:find(w.npcs,a);
const account=(w,a)=>w.economy?.accounts.find(x=>x.owner===a);
const item=(w,k)=>find(w.economy.catalog,k);
const stack=(a,k)=>find(a.items,k);
const qty=(a,k)=>stack(a,k)?.qty??0;
const access=(w,a,place)=>place.owner===null||place.owner===a;
const live=(w,a)=>!!actor(w,a)&&!actor(w,a).transit&&!(w.combat?.status==='active'&&(a==='player'||w.combat.opponentId===a));
const at=(w,a,l)=>live(w,a)&&actor(w,a).location===l;
const weight=(w,a)=>a.items.reduce((sum,x)=>sum+item(w,x.id).weight*x.qty,0);
const owns=(w,a)=>a==='player'||w.npcs.some(n=>n.id===a);
export function validateEconomy(w){
 const e=w.economy;if(e===undefined){ok(w.npcs.every(n=>n.economySession===undefined));return;}
 ok(keys(e,['currency','catalog','accounts','nodes','recipes','jobs','markets','properties','sessions'])&&name(e.currency));
 for(const k of ['catalog','accounts','nodes','recipes','jobs','markets','properties','sessions'])ok(Array.isArray(e[k])&&e[k].length<=100);
 const place=l=>w.locations.some(x=>x.id===l);
 const owner=a=>a===null||owns(w,a);
 ok(unique(e.catalog.map(x=>x.id))&&e.catalog.every(x=>keys(x,['id','name','weight','price','slot','maxCondition'])&&id(x.id)&&name(x.name)&&int(x.weight,1,100)&&int(x.price,1,10000)&&(x.slot===null?x.maxCondition===null:slots.includes(x.slot)&&int(x.maxCondition,1,100))));
 ok(unique(e.accounts.map(a=>a.owner))&&!!account(w,'player')&&e.accounts.every(a=>keys(a,['owner','cash','capacity','items','equipped'])&&owns(w,a.owner)&&int(a.cash,0,100000000)&&int(a.capacity,1,10000)&&Array.isArray(a.items)&&a.items.length<=100&&unique(a.items.map(x=>x.id))&&a.items.every(s=>{const t=item(w,s.id);return keys(s,['id','qty','condition'])&&t&&(t.slot===null?int(s.qty,1,10000)&&s.condition===null:s.qty===1&&int(s.condition,0,t.maxCondition))})&&weight(w,a)<=a.capacity&&keys(a.equipped,slots)&&slots.every(k=>a.equipped[k]===null||item(w,a.equipped[k])?.slot===k&&qty(a,a.equipped[k])===1&&stack(a,a.equipped[k]).condition>0)));
 ok(unique(e.properties.map(x=>x.id))&&e.properties.every(x=>keys(x,['id','name','location','owner'])&&id(x.id)&&name(x.name)&&place(x.location)&&owner(x.owner)));
 const site=x=>x.property===null||e.properties.some(p=>p.id===x.property&&p.location===x.location);
 const tool=x=>x.tool===null?x.wear===0:item(w,x.tool)?.slot==='tool'&&int(x.wear,1,100);
 ok(unique(e.nodes.map(x=>x.id))&&e.nodes.every(x=>keys(x,['id','name','location','owner','item','remaining','yield','minutes','tool','wear'])&&id(x.id)&&name(x.name)&&place(x.location)&&owner(x.owner)&&item(w,x.item)?.slot===null&&int(x.remaining,0,10000)&&int(x.yield,1,100)&&int(x.minutes,1,1440)&&tool(x)));
 ok(unique(e.recipes.map(x=>x.id))&&e.recipes.every(x=>keys(x,['id','name','location','property','inputs','output','qty','minutes','tool','wear'])&&id(x.id)&&name(x.name)&&place(x.location)&&site(x)&&Array.isArray(x.inputs)&&x.inputs.length>0&&x.inputs.length<=20&&unique(x.inputs.map(i=>i.id))&&x.inputs.every(i=>keys(i,['id','qty'])&&item(w,i.id)?.slot===null&&int(i.qty,1,100))&&!!item(w,x.output)&&!x.inputs.some(i=>i.id===x.output)&&int(x.qty,1,item(w,x.output).slot===null?100:1)&&int(x.minutes,1,1440)&&tool(x)));
 ok(unique(e.jobs.map(x=>x.id))&&e.jobs.every(x=>keys(x,['id','name','location','employer','minutes','pay'])&&id(x.id)&&name(x.name)&&place(x.location)&&x.employer!=='player'&&!!account(w,x.employer)&&int(x.minutes,1,1440)&&int(x.pay,1,10000)));
 ok(unique(e.markets.map(x=>x.id))&&e.markets.every(m=>keys(m,['id','name','location','merchant','offers'])&&id(m.id)&&name(m.name)&&place(m.location)&&m.merchant!=='player'&&!!account(w,m.merchant)&&Array.isArray(m.offers)&&unique(m.offers.map(x=>x.item))&&m.offers.every(o=>keys(o,['item','target'])&&item(w,o.item)?.slot===null&&int(o.target,1,100))));
 ok(unique(e.sessions.map(s=>s.actor))&&e.sessions.every(s=>{const event=w.events.find(x=>x.id===s.finish);return keys(s,['actor','finish','input','location','minutes','price','witnesses'])&&s.actor!=='player'&&!!account(w,s.actor)&&event&&!event.done&&event.routine?.kind==='economyFinish'&&event.routine.npc===s.actor&&event.routine.location===s.location&&w.events.some(start=>start.routine?.kind==='economyStart'&&start.routine.id===event.routine.start&&start.routine.npc===s.actor&&start.done&&start.routineOutcome==='applied'&&start.due+s.minutes===event.due)&&event.due>=w.minute&&at(w,s.actor,s.location)&&int(s.minutes,1,1440)&&(s.price===null||int(s.price,1,100000000))&&Array.isArray(s.witnesses)&&unique(s.witnesses)&&s.witnesses.every(n=>owns(w,n)&&n!==s.actor&&at(w,n,s.location))&&JSON.stringify(s.input)===JSON.stringify(event.routine.input)}));
}
function put(w,a,k,n,condition=null){
 let s=stack(a,k);
 if(n<0){ok(s&&s.qty>=-n);s.qty+=n;if(!s.qty){a.items=a.items.filter(x=>x!==s);for(const slot of slots)if(a.equipped[slot]===k)a.equipped[slot]=null;}return;}
 const t=item(w,k);ok(t&&weight(w,a)+n*t.weight<=a.capacity);
 if(t.slot!==null){ok(n===1&&!s);a.items.push({id:k,qty:1,condition:condition??t.maxCondition});}
 else if(s){ok(s.qty+n<=10000);s.qty+=n;}
 else{ok(a.items.length<100);a.items.push({id:k,qty:n,condition:null});}
}
function cash(from,to,amount){ok(from!==to&&int(amount,1,100000000)&&from.cash>=amount&&to.cash+amount<=100000000);from.cash-=amount;to.cash+=amount;}
function wear(a,k,n){if(!k)return;const s=stack(a,k);ok(s&&s.condition>=n&&a.equipped.tool===k);s.condition-=n;if(!s.condition)a.equipped.tool=null;}
function quote(w,m,k,n,mode){
 const offer=m.offers.find(o=>o.item===k);ok(offer);
 const stock=qty(account(w,m.merchant),k),base=item(w,k).price;
 // Unit-by-unit pricing based on stock; sell uses post-sale scarcity and discount.
 let total=0;
 for(let i=0;i<n;i++){
  const available=mode==='buy'?stock-i:stock+i+1;
  const price=base+Math.ceil(base*Math.max(0,offer.target-available)/offer.target);
  total+=mode==='buy'?price:Math.max(1,Math.floor(price/2));
 }
 return total;
}
export function economyDuration(w,input){
 if(!w.economy||!input||typeof input!=='object')return null;
 const e=w.economy,m=input.mode;
 if(m==='gather')return find(e.nodes,input.id)?.minutes??null;
 if(m==='craft')return find(e.recipes,input.id)?.minutes??null;
 if(m==='work')return find(e.jobs,input.id)?.minutes??null;
 if(m==='repair')return find(e.recipes,input.recipe)?.minutes??null;
 if(['buy','sell'].includes(m))return find(e.markets,input.id)?.offers.some(o=>o.item===input.item)&&int(input.qty,1,100)?1:null;
 if(['equip','unequip'].includes(m))return item(w,input.id)?.slot?1:null;
 return null;
}
function execute(w,a,input){
 const e=w.economy,u=account(w,a),mode=input.mode;ok(e&&u&&live(w,a)&&economyDuration(w,input));
 const location=actor(w,a).location;
 let minutes,text,witnesses=[],price=null;
 if(mode==='gather'){
  const x=find(e.nodes,input.id);ok(x&&x.location===location&&access(w,a,x)&&x.remaining>=x.yield&&gatheringAllowed(w,x));
  wear(u,x.tool,x.wear);put(w,u,x.item,x.yield);x.remaining-=x.yield;minutes=x.minutes;text='Получен ресурс: '+item(w,x.item).name+' × '+x.yield;
 }else if(mode==='craft'){
  const x=find(e.recipes,input.id);ok(x&&x.location===location&&(x.property===null||access(w,a,find(e.properties,x.property))));
  for(const i of x.inputs)put(w,u,i.id,-i.qty);wear(u,x.tool,x.wear);put(w,u,x.output,x.qty);minutes=x.minutes;text='Изготовлено: '+item(w,x.output).name+' × '+x.qty;
 }else if(mode==='buy'||mode==='sell'){
  const m=find(e.markets,input.id),k=input.item,n=input.qty;
  ok(m&&m.merchant!==a&&m.location===location&&at(w,m.merchant,location)&&canPoliticalTrade(w,a,m.merchant)&&int(n,1,100));
  const other=account(w,m.merchant);price=quote(w,m,k,n,mode);
  const from=mode==='buy'?other:u,to=mode==='buy'?u:other;put(w,from,k,-n);put(w,to,k,n);cash(to,from,price);
  minutes=1;witnesses=[m.merchant];text=(mode==='buy'?'Куплено: ':'Продано: ')+item(w,k).name+' × '+n+' за '+price+' '+e.currency;
 }else if(mode==='work'){
  const x=find(e.jobs,input.id);ok(x&&x.employer!==a&&x.location===location&&at(w,x.employer,location));cash(account(w,x.employer),u,x.pay);
  minutes=x.minutes;witnesses=[x.employer];text='Работа завершена, получено '+x.pay+' '+e.currency;
 }else if(mode==='equip'||mode==='unequip'){
  const t=item(w,input.id);ok(t?.slot&&qty(u,t.id)===1);
  if(mode==='equip'){ok(stack(u,t.id).condition>0&&u.equipped[t.slot]!==t.id);u.equipped[t.slot]=t.id;}
  else{ok(u.equipped[t.slot]===t.id);u.equipped[t.slot]=null;}
  minutes=1;text=(mode==='equip'?'Экипировано: ':'Снято: ')+t.name;
 }else if(mode==='repair'){
  const t=item(w,input.id),s=stack(u,input.id),x=find(e.recipes,input.recipe);
  // Repair is an authored recipe with the existing durable item as its output.
  ok(t?.slot&&s&&s.condition<t.maxCondition&&x&&x.output===t.id&&x.qty===1&&x.location===location&&(x.property===null||access(w,a,find(e.properties,x.property)))&&x.tool!==t.id);
  for(const i of x.inputs)put(w,u,i.id,-i.qty);wear(u,x.tool,x.wear);s.condition=t.maxCondition;minutes=x.minutes;text='Отремонтировано: '+t.name;
 }else ok(false);
 validateEconomy(w);return {minutes,text:text+'.',witnesses,price};
}
export function economyPlan(w,a,input){
 const copy=structuredClone(w),r=execute(copy,a,input);
 return {input:structuredClone(input),...r};
}
export function completeEconomy(w,a,plan){
 // Atomic replacement only after all constraints are rechecked. No price change without new choice.
 try{
  if(plan.input.mode==='gather'&&!gatheringAllowed(w,find(w.economy.nodes,plan.input.id),w.minute-plan.minutes,w.minute))return null;
  const copy=structuredClone(w),r=execute(copy,a,plan.input);
  if(r.price!==plan.price||r.minutes!==plan.minutes)return null;
  w.economy=copy.economy;return r;
 }catch{return null}
}
export function cancelEconomy(w,a){if(w.economy)w.economy.sessions=w.economy.sessions.filter(s=>s.actor!==a&&!s.witnesses.includes(a))}
export function economyPublic(w){
 const e=w.economy;if(!e)return null;
 const a=account(w,'player');
 return {currency:e.currency,cash:a.cash,weight:weight(w,a),capacity:a.capacity,inventory:a.items.map(s=>({name:item(w,s.id).name,quantity:s.qty,condition:s.condition,equipped:slots.some(k=>a.equipped[k]===s.id)})),properties:e.properties.filter(p=>p.owner==='player').map(p=>p.name),markets:e.markets.filter(m=>m.location===w.location&&at(w,m.merchant,w.location)&&canPoliticalTrade(w,'player',m.merchant)).map(m=>({name:m.name,offers:m.offers.map(o=>({name:item(w,o.item).name,stock:qty(account(w,m.merchant),o.item),buy:quote(w,m,o.item,1,'buy'),sell:quote(w,m,o.item,1,'sell')}))}))};
}
export function economyPartnerPresent(w,plan,a){
 return plan.witnesses.every(n=>at(w,n,actor(w,a).location));
}
export function applyEconomyRoutine(w,e,{playerStationary}){
 const slot=e.routine,n=find(w.npcs,slot.npc),a=n.id,finish=(text,significant=false,witnesses=[])=>{e.routineOutcome='applied';return {text,visibility:playerStationary&&w.location===n.location?'player':'hidden',witnesses:[...new Set([a,...witnesses])],significant}};
 const skip=()=>{e.routineOutcome='skipped';return null};
 if(slot.kind==='economyStart'){
  if(!at(w,a,slot.location)||n.research?.session||w.economy.sessions.some(s=>s.actor===a)||n.psychology&&n.psychology.activeGoal!==slot.goal)return skip();
  let plan;try{plan=economyPlan(w,a,slot.input)}catch{return skip()}
  const next=w.events.find(x=>x.id==='routine-'+Math.floor(e.due/1440)+'-'+slot.finish);
  if(!next||next.done||next.due-e.due!==plan.minutes)return skip();
  w.economy.sessions.push({actor:a,finish:next.id,input:slot.input,location:slot.location,minutes:plan.minutes,price:plan.price,witnesses:plan.witnesses});return finish((n.name||'NPC')+' приступает к хозяйственному занятию.');
 }
 const session=w.economy.sessions.find(s=>s.actor===a&&s.finish===e.id);
 if(!session)return skip();
 // A session only completes at its authored end; recheck stock, access and payment.
 w.economy.sessions=w.economy.sessions.filter(x=>x!==session);
 const r=completeEconomy(w,a,session);
 return r?finish((n.name||'NPC')+': '+r.text,true,r.witnesses):finish((n.name||'NPC')+' не завершает занятие.');
}
const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
export function parseEconomy(w,t){
 const e=w.economy;
 const match=/^(добываю|изготавливаю|работаю|экипирую|снимаю) (.+)$/.exec(t),trade=/^(покупаю|продаю) (\d{1,3}) (.+) у (.+)$/.exec(t),repair=/^ремонтирую (.+) по рецепту (.+)$/.exec(t);
 if(!match&&!trade&&!repair)return null;
 const bad={kind:'clarify',reason:'Уточни доступное хозяйственное действие, имущество или количество.'};
 if(!e)return bad;
 const one=(xs,n)=>{const a=xs.filter(x=>norm(x.name)===n);return a.length===1?a[0].id:null};
 let input;
 if(match){const mode={'добываю':'gather','изготавливаю':'craft','работаю':'work','экипирую':'equip','снимаю':'unequip'}[match[1]],xs=mode==='gather'?e.nodes:mode==='craft'?e.recipes:mode==='work'?e.jobs:e.catalog;input={kind:'economy',mode,id:one(xs,match[2])}}
 else if(trade)input={kind:'economy',mode:trade[1]==='покупаю'?'buy':'sell',qty:Number(trade[2]),item:one(e.catalog,trade[3]),id:one(e.markets,trade[4])};
 else input={kind:'economy',mode:'repair',id:one(e.catalog,repair[1]),recipe:one(e.recipes,repair[2])};
 try{economyPlan(w,'player',input);return input}catch{return bad}
}

export function wearCombatEquipment(w,action,received){
 const a=account(w,'player');if(!a)return [];
 const worn=[];
 for(const slot of [ ...(action==='strike'?['weapon']:[]), ...(received?['armor']:[])]){
  const k=a.equipped[slot];if(!k)continue;
  const s=stack(a,k);s.condition=Math.max(0,s.condition-1);
  if(!s.condition){a.equipped[slot]=null;worn.push(item(w,k).name+' больше нельзя использовать без ремонта.');}
 }
 return worn;
}
