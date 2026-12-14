// Fictional political simulation. Only explicit game time drives authored meetings.
const ok=v=>{if(!v)throw Error('Invalid political state or action')};
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(x)&&!['__proto__','prototype','constructor'].includes(x);
const keys=(x,a)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=100&&!/[\r\n]/.test(x);
const message=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=350&&!/[\r\n]/.test(x);
const unique=a=>new Set(a).size===a.length;
const find=(a,id)=>a.find(x=>x.id===id);
const clamp=x=>Math.max(-100,Math.min(100,x));
const state=w=>w.politics;
const faction=(w,k)=>find(state(w).factions,k);
const territory=(w,l)=>state(w)?.territories.find(t=>t.location===l);
const rep=(w,k)=>state(w).player.reputation.find(r=>r.faction===k)?.value??0;
const relation=(w,a,b)=>state(w).relations.find(r=>r.a===a&&r.b===b||r.a===b&&r.b===a);
const at=(w,n,l)=>w.npcs.some(x=>x.id===n&&x.location===l&&!x.transit);
const affiliation=(w,a)=>a==='player'?state(w).player.member:state(w).factions.find(f=>f.members.includes(a))?.id??null;
const eventId=(day,k)=>'politics-'+day+'-'+k;
export function validatePolitics(w){
 const p=state(w);if(p===undefined){ok(w.events.every(e=>e.political===undefined&&!e.id.startsWith('politics-')));return;}
 ok(keys(p,['factions','relations','territories','agenda','player','bulletins'])&&['factions','relations','territories','agenda','bulletins'].every(k=>Array.isArray(p[k])&&p[k].length<=2048));
 const place=l=>w.locations.some(x=>x.id===l);
 ok(p.factions.length<=32&&unique(p.factions.map(f=>f.id))&&p.factions.every(f=>keys(f,['id','name','public','kind','goal','supplies','need','leader','members'])&&id(f.id)&&name(f.name)&&typeof f.public==='boolean'&&['state','guild','clan'].includes(f.kind)&&['cooperate','trade','guard'].includes(f.goal)&&int(f.supplies,0,10000)&&int(f.need,1,100)&&Array.isArray(f.members)&&unique(f.members)&&f.members.every(n=>w.npcs.some(x=>x.id===n))&&f.members.includes(f.leader)));
 ok(unique(p.factions.flatMap(f=>f.members)));
 ok(unique(p.relations.map(r=>[r.a,r.b].sort().join(':')))&&p.relations.every(r=>keys(r,['a','b','trustAB','trustBA','pact','embargoA','embargoB'])&&r.a<r.b&&!!faction(w,r.a)&&!!faction(w,r.b)&&int(r.trustAB,-100,100)&&int(r.trustBA,-100,100)&&['none','trade','alliance'].includes(r.pact)&&typeof r.embargoA==='boolean'&&typeof r.embargoB==='boolean'&&(r.pact==='none'||!r.embargoA&&!r.embargoB)));
 ok(unique(p.territories.map(t=>t.location))&&p.territories.every(t=>keys(t,['location','controller','policy','minRep'])&&place(t.location)&&(t.controller===null||faction(w,t.controller)?.public)&&['open','reputation','members','closed'].includes(t.policy)&&int(t.minRep,-100,100)&&(t.controller!==null||t.policy==='open')));
 ok(keys(p.player,['member','reputation','permits'])&&(p.player.member===null||faction(w,p.player.member)?.public)&&Array.isArray(p.player.reputation)&&unique(p.player.reputation.map(r=>r.faction))&&p.player.reputation.every(r=>keys(r,['faction','value'])&&faction(w,r.faction)?.public&&int(r.value,-100,100))&&Array.isArray(p.player.permits)&&unique(p.player.permits)&&p.player.permits.every(k=>p.territories.some(t=>t.location===k&&t.controller!==null)));
 ok(p.agenda.length<=48&&unique(p.agenda.map(a=>a.id))&&p.agenda.every(a=>id(a.id)&&int(a.at,0,1439)&&place(a.location)&&['council','talks','delivery','news'].includes(a.kind)));
 for(const a of p.agenda){
  if(a.kind==='council')ok(keys(a,['id','at','location','kind','faction'])&&!!faction(w,a.faction));
  if(a.kind==='talks')ok(keys(a,['id','at','location','kind','a','b'])&&a.a!==a.b&&!!relation(w,a.a,a.b));
  if(a.kind==='delivery')ok(keys(a,['id','at','location','kind','a','b','amount'])&&a.a!==a.b&&!!relation(w,a.a,a.b)&&int(a.amount,1,100));
  if(a.kind==='news'){const src=find(p.agenda,a.source);ok(keys(a,['id','at','location','kind','source'])&&src&&src.kind!=='news'&&src.kind!=='delivery'&&src.at<a.at);}
 }
 ok(unique(p.bulletins.map(b=>b.id))&&p.bulletins.every(b=>{const e=w.events.find(e=>e.id===b.id);return keys(b,['id','location','text','source'])&&e?.done&&e.political?.kind==='news'&&e.political.location===b.location&&message(b.text)&&w.events.some(x=>x.id===b.source&&x.political&&x.done&&x.politicalOutcome?.publicText===b.text&&x.id===eventId(Math.floor(e.due/1440),e.political.source))}));
 for(const e of w.events.filter(x=>x.political||x.id.startsWith('politics-'))){
  const a=e.political,day=Math.floor(e.due/1440);
  ok(!!a&&e.id===eventId(day,a.id)&&e.due===day*1440+a.at&&e.kind==='world'&&e.visibility==='hidden'&&e.witnesses.length===0&&e.effect===undefined&&e.routine===undefined&&JSON.stringify(find(p.agenda,a.id))===JSON.stringify(a)&&e.text==='Political opportunity');
  ok(e.done?keys(e.politicalOutcome,['publicText'])&&(e.politicalOutcome.publicText===null||message(e.politicalOutcome.publicText)):e.politicalOutcome===undefined);
 }
}
export function materializePolitics(w,end){
 if(!state(w))return;
 for(let day=Math.floor(w.minute/1440);day<=Math.floor(end/1440);day++)for(const a of state(w).agenda){
  const due=day*1440+a.at,id=eventId(day,a.id);
  if(due<w.minute||w.events.some(e=>e.id===id))continue;
  ok(w.events.length<2048);w.events.push({id,due,kind:'world',text:'Political opportunity',visibility:'hidden',done:false,witnesses:[],political:structuredClone(a)});
 }
}
function present(w,f,l){return at(w,f.leader,l);}
export function applyPolitics(w,e,{playerStationary}){
 const p=state(w),a=e.political,local=playerStationary&&a.location===w.location;
 const emit=(text,witnesses=[],pub=null)=>{e.politicalOutcome={publicText:pub};return text?{text,visibility:pub&&local?'player':'hidden',witnesses,significant:true}:null};
 if(a.kind==='news'){
  const src=w.events.find(x=>x.id===eventId(Math.floor(e.due/1440),a.source)),text=src?.politicalOutcome?.publicText;
  if(!text)return emit(null);
  p.bulletins.push({id:e.id,location:a.location,text,source:src.id});
  return emit(text,w.npcs.filter(n=>n.location===a.location&&!n.transit).map(n=>n.id),text);
 }
 if(a.kind==='council'){
  const f=faction(w,a.faction);if(!present(w,f,a.location))return emit(null);
  // Finite supplies are consumed by civic upkeep, never conjured by a meeting.
  if(f.supplies>=f.need){f.supplies-=f.need;return emit(f.name+': совет выделил запасы на содержание поселений.',[f.leader],f.public?f.name+': совет выделил запасы на содержание поселений.':null)}
  const gated=f.public&&f.goal==='guard'?p.territories.filter(t=>t.controller===f.id&&t.policy==='open'):[];
  for(const t of gated){t.policy='reputation';t.minRep=Math.max(t.minRep,10);}
  const text=f.name+': совет столкнулся с нехваткой запасов.'+(gated.length?' Введено ограничение на въезд.':'');
  return emit(text,[f.leader],f.public?text:null);
 }
 const f=faction(w,a.a),g=faction(w,a.b),r=relation(w,f.id,g.id);
 if(a.kind==='talks'){
  if(!present(w,f,a.location)||!present(w,g,a.location))return emit(null);
  const actors=[f.id===r.a?f:g,f.id===r.a?g:f],publicResult=f.public&&g.public;
  const policy=(x,trust)=>x.goal==='guard'&&trust<0?'embargo':x.goal==='guard'&&trust<30?'decline':x.goal==='trade'?'trade':'cooperate';
  const first=policy(actors[0],r.trustAB),second=policy(actors[1],r.trustBA);
  let text;
  if(first==='embargo'||second==='embargo'){r.embargoA=first==='embargo';r.embargoB=second==='embargo';r.pact='none';r.trustAB=clamp(r.trustAB-5);r.trustBA=clamp(r.trustBA-5);text='переговоры завершились ограничением торговли.'}
  else if(first==='decline'||second==='decline'){text='стороны не достигли соглашения.'}
  else{
   r.embargoA=false;r.embargoB=false;r.trustAB=clamp(r.trustAB+5);r.trustBA=clamp(r.trustBA+5);
   r.pact=first==='cooperate'&&second==='cooperate'&&r.trustAB>=30&&r.trustBA>=30?'alliance':'trade';
   text=r.pact==='alliance'?'заключён союз.':'достигнуто торговое соглашение.';
  }
  const message=f.name+' и '+g.name+': '+text;
  return emit(message,[f.leader,g.leader],publicResult?message:null);
 }
 // Delivery between established partners: no movement of player funds or supplies.
 if(r.pact==='none'||r.embargoA||r.embargoB||f.supplies-f.need<a.amount||g.supplies+a.amount>10000||g.supplies>=g.need||!present(w,f,a.location)||!present(w,g,a.location))return emit(null);
 f.supplies-=a.amount;g.supplies+=a.amount;
 return emit(f.name+' передала запасы '+g.name+'.',[f.leader,g.leader],null);
}
export function canEnter(w,from,to,a='player'){
 const t=territory(w,to);if(!t||t.policy==='open'||from===to||territory(w,from)?.controller===t.controller)return true;
 if(t.policy==='closed')return false;
 const member=affiliation(w,a);
 if(member===t.controller)return true;
 if(a!=='player')return false;
 if(state(w).player.permits.includes(to))return true;
 return t.policy==='reputation'&&rep(w,t.controller)>=t.minRep;
}
export function canPoliticalTrade(w,a,b){
 if(!state(w))return true;
 const x=affiliation(w,a),y=affiliation(w,b);
 if(!x||!y||x===y)return true;
 const r=relation(w,x,y);return !r||!r.embargoA&&!r.embargoB;
}
export function civicPlan(w,input){
 const p=state(w),f=p&&faction(w,input.id);ok(f?.public&&present(w,f,w.location));
 const t=territory(w,input.destination);
 if(input.mode==='join')ok(p.player.member===null&&rep(w,f.id)>=20);
 else if(input.mode==='leave')ok(p.player.member===f.id);
 else if(input.mode==='permit')ok(t?.controller===f.id&&['members','reputation'].includes(t.policy)&&!p.player.permits.includes(t.location)&&rep(w,f.id)>=t.minRep&&rep(w,f.id)>=0);
 else ok(false);
 return {input:structuredClone(input),minutes:5,leader:f.leader};
}
export function completeCivic(w,plan){
 try{civicPlan(w,plan.input)}catch{return null}
 const p=state(w),f=faction(w,plan.input.id),m=plan.input.mode;
 if(m==='join')p.player.member=f.id;
 if(m==='leave')p.player.member=null;
 if(m==='permit')p.player.permits.push(plan.input.destination);
 return (m==='join'?'Вступление: ':m==='leave'?'Выход: ':'Получено разрешение от ')+f.name+'.';
}
export function rewardCivicWork(w,witnesses){
 if(!state(w)||witnesses.length!==1)return null;
 const f=state(w).factions.find(f=>f.public&&f.members.includes(witnesses[0]));if(!f)return null;
 const r=state(w).player.reputation.find(r=>r.faction===f.id);
 if(r)r.value=clamp(r.value+2);else state(w).player.reputation.push({faction:f.id,value:2});
 return 'Репутация у '+f.name+' изменилась после выполненной работы.';
}
export function politicsPublic(w){
 const p=state(w);if(!p)return null;const t=territory(w,w.location);
 return {authority:t?.controller?faction(w,t.controller).name:null,policy:t?.policy??'open',member:p.player.member?faction(w,p.player.member).name:null,reputation:p.player.reputation.map(r=>({faction:faction(w,r.faction).name,value:r.value})),permits:p.player.permits.map(k=>find(w.locations,k).name),news:p.bulletins.filter(b=>b.location===w.location).slice(-10).map(b=>b.text)};
}
const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
export function parseCivic(w,t){
 const match=/^(вступаю в|выхожу из) (.+)$/.exec(t),permit=/^прошу разрешение у (.+) на вход в (.+)$/.exec(t);
 if(!match&&!permit)return null;
 const bad={kind:'clarify',reason:'Уточни доступное объединение или разрешение.'};
 if(!state(w))return bad;
 const one=(a,n)=>{const xs=a.filter(x=>norm(x.name)===n);return xs.length===1?xs[0].id:null};
 const input={kind:'civic',mode:permit?'permit':match[1]==='вступаю в'?'join':'leave',id:one(state(w).factions.filter(f=>f.public),permit?permit[1]:match[2]),...(permit?{destination:one(w.locations,permit[2])}:{})};
 try{civicPlan(w,input);return input}catch{return bad}
}
