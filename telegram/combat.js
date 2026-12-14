// Abstract fictional-game combat only. Units are synthetic, not medical or
// real-world combat guidance. No production player state enters this prototype.
const ensure=ok=>{if(!ok)throw Error('Invalid combat state or action')};
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const keys=(o,list)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===list.length&&list.every(k=>Object.hasOwn(o,k));
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(s)&&!['__proto__','constructor','prototype'].includes(s);
const clamp=(v,max=100)=>Math.max(0,Math.min(max,v));
const statuses=['active','victory','defeat','draw','retreated','surrendered','interrupted'];
const costs={strike:12,guard:4,dodge:10,energy:8,hold:0,retreat:10,surrender:0};
const names={strike:'атака',guard:'защита',dodge:'уклонение',energy:'энергетическое действие',hold:'выжидание',retreat:'попытка отступления',surrender:'сдача'};
function validateFighter(f){
 ensure(keys(f,['condition','stamina','energy','strain','power','reaction','durability','regen','ability','style']));
 ensure(['condition','stamina','energy','strain','power','reaction','durability'].every(k=>int(f[k],0,100))&&int(f.regen,0,2));
 ensure(['assertive','cautious','balanced'].includes(f.style));
 ensure(f.ability===null||(keys(f.ability,['system','power','cost'])&&id(f.ability.system)&&int(f.ability.power,1,100)&&int(f.ability.cost,1,100)));
}
export function opponentPresent(w){
 const c=w.combat,n=w.npcs.find(n=>n.id===c?.opponentId);
 return !!n&&n.location===w.location&&!n.transit;
}
export function validateCombat(w){
 const c=w.combat;if(c===undefined)return;
 ensure(keys(c,['rules','player','opponent','opponentId','status','round','kits']));
 ensure(keys(c.rules,['energySystem','maxEnergyPower','safeLocations'])&&(c.rules.energySystem===null||id(c.rules.energySystem))&&int(c.rules.maxEnergyPower,0,100)&&Array.isArray(c.rules.safeLocations)&&new Set(c.rules.safeLocations).size===c.rules.safeLocations.length&&c.rules.safeLocations.every(id=>w.locations.some(l=>l.id===id)));
 ensure(w.npcs.some(n=>n.id===c.opponentId)&&statuses.includes(c.status)&&int(c.round,0,1000000)&&int(c.kits,0,20));
 validateFighter(c.player);validateFighter(c.opponent);
 const p=c.player.condition,o=c.opponent.condition;
 ensure(c.status==='active'?p>0&&o>0&&opponentPresent(w):
  c.status==='victory'?p>0&&o===0:c.status==='defeat'?p===0&&o>0:c.status==='draw'?p===0&&o===0:p>0&&o>0);
}
export function permittedActions(f,rules,{player=false}={}){
 if(f.condition===0)return [];
 const options=['hold'];
 for(const a of ['strike','guard','dodge'])if(f.stamina>=costs[a]&&(a!=='dodge'||f.condition>20&&f.strain<80))options.push(a);
 if(f.ability&&rules.energySystem===f.ability.system&&f.ability.power<=rules.maxEnergyPower&&f.energy>=f.ability.cost&&f.stamina>=costs.energy)options.push('energy');
 if(player){
  if(f.condition>20&&f.strain<80&&f.stamina>=costs.retreat)options.push('retreat');
  options.push('surrender');
 }
 return options;
}
export function npcCombatChoice(f,rules){
 // Only own capabilities/state. No inspection of player's selected move.
 const options=permittedActions(f,rules);
 if(!options.length)return null;
 const priority=f.condition<30||f.strain>=70||f.style==='cautious'?['guard','dodge','hold']:
  f.style==='assertive'?['energy','strike','guard','hold']:['strike','guard','energy','hold'];
 return priority.find(a=>options.includes(a))||'hold';
}
function spend(f,a){
 f.stamina-=costs[a];
 if(a==='energy')f.energy-=f.ability.cost;
 // Abstract fatigue of actions, separate from condition damage.
 if(a==='hold')f.stamina=clamp(f.stamina+3);
 else if(a!=='surrender')f.strain=clamp(f.strain+Math.floor(costs[a]/4));
}
function damage(attacker,action,defender,defense){
 if(!['strike','energy'].includes(action))return 0;
 const base=action==='energy'?attacker.ability.power:attacker.power;
 // Fixed absolute strengths, no opponent scaling and no body-target tactics.
 const effective=Math.floor(base*(50+attacker.condition)/150*(100-Math.floor(attacker.strain/2))/100);
 const raw=Math.max(0,effective-Math.floor(defender.durability/4));
 const reduction=defense==='guard'?Math.min(raw,Math.floor(defender.durability/3)+5):
  defense==='dodge'?Math.min(raw,Math.floor(defender.reaction/3)+5):0;
 return clamp(raw-reduction);
}
function harm(f,amount){f.condition=clamp(f.condition-amount);f.strain=clamp(f.strain+Math.ceil(amount/2));}
export function resolveCombat(w,action){
 const c=w.combat;ensure(c?.status==='active'&&opponentPresent(w)&&permittedActions(c.player,c.rules,{player:true}).includes(action));
 const p=c.player,o=c.opponent,opp=npcCombatChoice(o,c.rules);
 c.round++;
 if(action==='surrender'){c.status='surrendered';return {text:'Бой прекращён по твоему решению сдаться.',significant:true};}
 // Both choices are evaluated from pre-round state before resource changes.
 const inflicted=damage(p,action,o,opp),received=damage(o,opp,p,action);
 spend(p,action);spend(o,opp);harm(p,received);harm(o,inflicted);
 if(!p.condition&&!o.condition)c.status='draw';
 else if(!p.condition)c.status='defeat';
 else if(!o.condition)c.status='victory';
 else if(action==='retreat'&&received===0)c.status='retreated';
 const end={victory:' Противник больше не может продолжать бой.',defeat:' Твой персонаж больше не может продолжать бой.',draw:' Оба участника больше не могут продолжать бой.',retreated:' Удалось прекратить бой; местоположение не изменилось.'}[c.status]||'';
 const retreat=action==='retreat'&&c.status==='active'?' Отступление не удалось.':'';
 // Display only performed action and observable effect; no opponent scores.
 const text='Твой выбор: '+names[action]+'. Ответ противника: '+names[opp]+'. '+(inflicted?'Противник получил условное повреждение.':'Действие не нанесло повреждения противнику.')+' '+(received?'Твой персонаж получил условное повреждение.':'Твой персонаж не получил повреждения.')+retreat+end;
 return {text,significant:c.status!=='active'||received>=20||inflicted>=20};
}
export function canRecover(w,kind){
 const c=w.combat;
 return !!c&&c.status!=='active'&&c.player.condition>0&&c.rules.safeLocations.includes(w.location)&&(kind==='rest'||kind==='care'&&c.kits>0);
}
export function recoverCombat(w,kind,minutes){
 ensure(canRecover(w,kind)&&int(minutes,1,1440));
 const c=w.combat,p=c.player;
 if(kind==='care'){ensure(minutes===5);c.kits--;p.condition=clamp(p.condition+15);p.strain=clamp(p.strain-10);}
 else{p.stamina=clamp(p.stamina+2*minutes);p.strain=clamp(p.strain-minutes);p.condition=clamp(p.condition+p.regen*minutes);}
 return kind==='care'?'Использован один условный ресурс восстановления.':'Завершён период отдыха.';
}
export function combatPublic(w){
 const c=w.combat;if(!c)return null;
 const p=c.player,o=c.opponent;
 return {status:c.status,round:c.round,condition:p.condition,stamina:p.stamina,energy:p.energy,strain:p.strain,kits:c.kits,
  opponent:opponentPresent(w)?(o.condition===0?'не может сражаться':o.condition<=30?'ослаблен':'в боеспособном состоянии'):null,
  actions:c.status==='active'&&!w.pending?permittedActions(p,c.rules,{player:true}):[]};
}
