// Optional authored geography. Deterministic fictional weather, not a real forecast.
// Nothing advances outside the explicit simulated clock.
const ok=x=>{if(!x)throw Error('Invalid geography state or action')};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=80&&!/[\r\n]/.test(x);
const unique=a=>new Set(a).size===a.length;
const keys=(x,a)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const modes=['walk','ride','boat'],weatherTypes=['clear','rain','storm','snow','fog'];
const weatherNames={clear:'Ясно',rain:'Дождь',storm:'Буря',snow:'Снег',fog:'Туман'};
const modeNames={walk:'Пешком',ride:'Верхом',boat:'На лодке'};
const site=(w,l)=>w.geography?.sites.find(s=>s.location===l);
const region=(w,l)=>w.geography?.regions.find(r=>r.id===site(w,l)?.region);
const link=(w,a,b)=>w.geography?.links.find(r=>r.from===a&&r.to===b);
const tickId=(day,loc)=>'nature-'+day+'-'+loc;
const dayOf=m=>Math.floor(m/1440);
export function calendarAt(w,m=w.minute){
 const c=w.geography.calendar,len=c.seasons.reduce((a,s)=>a+s.days,0),day=dayOf(m)+c.offset;
 let d=day%len;
 const season=c.seasons.find(s=>{if(d<s.days)return true;d-=s.days;return false});
 const min=m%1440;
 return {year:Math.floor(day/len)+1,day:day%len+1,season:season.name,seasonIndex:c.seasons.indexOf(season),daylight:min>=season.sunrise&&min<season.sunset};
}
export function weatherAt(w,location,m=w.minute){
 const r=region(w,location);if(!r)return null;
 const cal=calendarAt(w,m),p=r.climate[cal.seasonIndex],slot=Math.floor(m/w.geography.calendar.weatherMinutes);
 const kind=p.pattern[(slot+r.phase)%p.pattern.length];
 return {kind,temperature:p.temperature+(cal.daylight?2:-2),daylight:cal.daylight};
}
export function knownLocation(w,l){return !w.geography||w.geography.known.includes(l)}
export function validateGeography(w){
 const g=w.geography;if(g===undefined){ok(w.events.every(e=>!e.id.startsWith('nature-')&&e.nature===undefined));return}
 const place=l=>w.locations.some(x=>x.id===l);
 ok(keys(g,['calendar','regions','sites','links','known','species','renewables'])&&['regions','sites','links','known','species','renewables'].every(k=>Array.isArray(g[k])&&g[k].length<=100));
 const c=g.calendar;
 ok(keys(c,['offset','weatherMinutes','seasons'])&&int(c.offset,0,10000)&&[60,180,360,720].includes(c.weatherMinutes)&&Array.isArray(c.seasons)&&c.seasons.length>=1&&c.seasons.length<=12&&unique(c.seasons.map(s=>s.name))&&c.seasons.every(s=>keys(s,['name','days','sunrise','sunset'])&&name(s.name)&&int(s.days,1,365)&&int(s.sunrise,0,1439)&&int(s.sunset,s.sunrise+1,1440)));
 ok(g.regions.length>0&&unique(g.regions.map(r=>r.id))&&g.regions.every(r=>keys(r,['id','name','phase','climate'])&&id(r.id)&&name(r.name)&&int(r.phase,0,10000)&&Array.isArray(r.climate)&&r.climate.length===c.seasons.length&&r.climate.every(p=>keys(p,['temperature','pattern'])&&int(p.temperature,-70,60)&&Array.isArray(p.pattern)&&p.pattern.length>=1&&p.pattern.length<=24&&p.pattern.every(x=>weatherTypes.includes(x)))));
 ok(g.sites.length===w.locations.length&&unique(g.sites.map(s=>s.location))&&g.sites.every(s=>keys(s,['location','region','terrain','kind'])&&id(s.location)&&place(s.location)&&g.regions.some(r=>r.id===s.region)&&name(s.terrain)&&['city','village','wild','site'].includes(s.kind)));
 ok(unique(g.known)&&g.known.every(place)&&g.known.includes(w.location));
 ok(unique(g.links.map(r=>r.from+':'+r.to))&&g.links.every(r=>keys(r,['from','to','distance','discoverable','modes'])&&r.from!==r.to&&w.routes.some(x=>x.from===r.from&&x.to===r.to)&&int(r.distance,1,100000)&&typeof r.discoverable==='boolean'&&Array.isArray(r.modes)&&r.modes.length>0&&unique(r.modes.map(m=>m.kind))&&r.modes.every(m=>keys(m,['kind','minutes','closed','slow'])&&modes.includes(m.kind)&&int(m.minutes,1,720)&&Array.isArray(m.closed)&&unique(m.closed)&&m.closed.every(k=>weatherTypes.includes(k))&&Array.isArray(m.slow)&&unique(m.slow)&&m.slow.every(k=>weatherTypes.includes(k)&&!m.closed.includes(k)))));
 ok(g.links.length===w.routes.length&&w.routes.every(r=>link(w,r.from,r.to)));
 ok(unique(g.species.map(s=>s.id))&&g.species.every(s=>keys(s,['id','name','location','kind','observable','population','capacity','growth','stress'])&&id(s.id)&&name(s.name)&&place(s.location)&&['flora','fauna'].includes(s.kind)&&typeof s.observable==='boolean'&&int(s.capacity,1,10000)&&int(s.population,0,s.capacity)&&int(s.growth,0,100)&&Array.isArray(s.stress)&&unique(s.stress)&&s.stress.every(k=>weatherTypes.includes(k))));
 ok(unique(g.renewables.map(r=>r.node))&&g.renewables.every(r=>{const n=w.economy?.nodes.find(n=>n.id===r.node);return keys(r,['node','capacity','growth','closed','stress'])&&n&&int(r.capacity,1,10000)&&n.remaining<=r.capacity&&int(r.growth,0,100)&&['closed','stress'].every(k=>Array.isArray(r[k])&&unique(r[k])&&r[k].every(v=>weatherTypes.includes(v)))}));
 for(const e of w.events.filter(e=>e.nature!==undefined||e.id.startsWith('nature-'))){
  ok(g.sites.some(s=>s.location===e.nature)&&e.id===tickId(dayOf(e.due),e.nature)&&e.due>0&&e.due%1440===0&&e.kind==='world'&&e.visibility==='hidden'&&e.text==='Nature cycle'&&!e.routine&&!e.political&&!e.effect&&e.witnesses.length===0);
 }
}
function allowed(w,a,b,mode,minute){
 return ![weatherAt(w,a,minute)?.kind,weatherAt(w,b,minute)?.kind].some(k=>mode.closed.includes(k));
}
export function travelPlan(w,route,kind='walk'){
 if(!w.geography)return kind==='walk'?{minutes:route.minutes,mode:null}:null;
 const m=link(w,route.from,route.to)?.modes.find(x=>x.kind===kind);
 if(!m||!allowed(w,route.from,route.to,m,w.minute))return null;
 const weather=weatherAt(w,route.from).kind;
 return {minutes:m.minutes*(m.slow.includes(weather)?2:1),mode:m};
}
function firstBlocked(w,start,end,allows){
 if(!w.geography)return null;
 const span=w.geography.calendar.weatherMinutes;
 if(!allows(start))return start;
 for(let t=(Math.floor(start/span)+1)*span;t<=end;t+=span)if(!allows(t))return t;
 return null;
}
export function travelBlockedAt(w,route,plan,start,end){
 return plan.mode?firstBlocked(w,start,end,t=>allowed(w,route.from,route.to,plan.mode,t)):null;
}
// Existing authored NPC times stay fixed, but their walk cannot cross a closure.
export function routineTravelAllowed(w,from,to,start,end){
 if(!w.geography)return true;
 const m=link(w,from,to)?.modes.find(x=>x.kind==='walk');
 return !!m&&firstBlocked(w,start,end,t=>allowed(w,from,to,m,t))===null;
}
export function gatheringAllowed(w,node,start=w.minute,end=start){
 const r=w.geography?.renewables.find(r=>r.node===node.id);
 return !r||firstBlocked(w,start,end,t=>!r.closed.includes(weatherAt(w,node.location,t).kind))===null;
}
export function explore(w){
 const found=w.geography.links.filter(r=>r.from===w.location&&r.discoverable&&!knownLocation(w,r.to)).map(r=>r.to);
 w.geography.known.push(...found);
 return found.map(l=>w.locations.find(x=>x.id===l).name);
}
export function materializeNature(w,end){
 if(!w.geography)return;
 for(let day=Math.max(1,Math.ceil(w.minute/1440));day<=dayOf(end);day++)for(const s of w.geography.sites){
  const due=day*1440,id=tickId(day,s.location);
  if(w.events.some(e=>e.id===id))continue;
  ok(w.events.length<2048);
  w.events.push({id,due,kind:'world',text:'Nature cycle',visibility:'hidden',done:false,witnesses:[],nature:s.location});
 }
}
export function applyNature(w,e,{playerStationary}){
 const g=w.geography,l=e.nature,k=weatherAt(w,l).kind;
 let changed=false;
 for(const s of g.species.filter(s=>s.location===l)){
  const n=s.population===0?0:Math.max(0,Math.min(s.capacity,s.population+(s.stress.includes(k)?-s.growth:s.growth)));
  changed||=n!==s.population;s.population=n;
 }
 for(const r of g.renewables){
  const n=w.economy.nodes.find(n=>n.id===r.node);if(n.location!==l||r.stress.includes(k))continue;
  const amount=Math.min(r.capacity,n.remaining+r.growth);changed||=amount!==n.remaining;n.remaining=amount;
 }
 // No remote population counts or hidden species names in player view.
 return changed?{text:'Обновился природный цикл: '+w.locations.find(x=>x.id===l).name+'.',visibility:'hidden',witnesses:[]}:null;
}
export function geographyPublic(w){
 const g=w.geography,c=calendarAt(w),s=site(w,w.location),r=region(w,w.location),weather=weatherAt(w,w.location);
 return {calendar:{year:c.year,day:c.day,season:c.season,daylight:c.daylight},weather:{name:weatherNames[weather.kind],temperature:weather.temperature},region:r.name,terrain:s.terrain,kind:s.kind,
  known:g.known.map(l=>w.locations.find(x=>x.id===l).name),
  routes:g.links.filter(x=>x.from===w.location&&knownLocation(w,x.to)).map(x=>({destination:w.locations.find(l=>l.id===x.to).name,distance:x.distance,modes:x.modes.map(m=>({name:modeNames[m.kind],minutes:travelPlan(w,x,m.kind)?.minutes??null}))})),
  nature:g.species.filter(x=>x.location===w.location&&x.observable&&x.population>0).map(x=>({name:x.name,kind:x.kind}))};
}
