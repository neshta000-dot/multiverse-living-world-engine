import {personalityBias} from './personality.js';
// Bounded fictional NPC motivation model; never infer real-player psychology.
// All state is private to the coordinator. Only observed actions become public.
const clamp=x=>Math.max(0,Math.min(1000,x));
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const modes=['work','rest','social'];
const ensure=ok=>{if(!ok)throw Error('Invalid NPC psychology')};
const keys=(x,list)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===list.length&&list.every(k=>Object.hasOwn(x,k));
export function validatePsychology(n){
 const p=n.psychology;
 if(p===undefined)return;
 ensure(keys(p,['fatigue','socialNeed','stress','sociability','persistence','caution','goals','activeGoal']));
 ensure(['fatigue','socialNeed','stress'].every(k=>int(p[k],0,1000))&&['sociability','persistence','caution'].every(k=>int(p[k],0,100)));
 ensure(Array.isArray(p.goals)&&p.goals.length>0&&p.goals.length<=16&&new Set(p.goals.map(g=>g?.id)).size===p.goals.length);
 ensure(p.goals.every(g=>keys(g,['id','mode','base'])&&n.goals.includes(g.id)&&modes.includes(g.mode)&&int(g.base,0,1000)));
 ensure(n.goalProgress===undefined||(n.goalProgress&&typeof n.goalProgress==='object'&&!Array.isArray(n.goalProgress)&&Object.entries(n.goalProgress).every(([g,v])=>n.goals.includes(g)&&int(v,0,100))));
 ensure(p.goals.some(g=>g.id===p.activeGoal)&&p.activeGoal===rankGoals(n)[0].id);
}
export function rankGoals(n){
 const p=n.psychology;
 if(!p)return [];
 const bias=personalityBias(n);
 return p.goals.map(g=>{
  const progress=Object.hasOwn(n.goalProgress||{},g.id)?n.goalProgress[g.id]:0;
  const score=g.mode==='rest'?g.base+2*p.fatigue+p.stress:
   g.mode==='social'?g.base+2*p.socialNeed+5*p.sociability-p.stress+5*bias.openness:
   g.base+5*p.persistence-p.fatigue-p.stress-10*progress+5*bias.discipline;
  return {...g,score};
 }).sort((a,b)=>b.score-a.score|| (a.id<b.id?-1:a.id>b.id?1:0));
}
export function refreshGoal(n){if(n.psychology)n.psychology.activeGoal=rankGoals(n)[0].id;}
export function advancePsychology(w,to,{dailyRest=false}={}){
 ensure(int(to,w.minute,10000000));
 const dt=to-w.minute;
 for(const n of w.npcs){
  const p=n.psychology;if(!p)continue;
  // The tutorial world has a deterministic daily recovery window for
  // non-travelling NPCs. Split at boundaries so duration batching cannot
  // change fatigue. Other simulation fixtures keep their authored routines.
  if(dailyRest&&!n.transit){
   let t=w.minute;
   while(t<to){
    const clock=t%1440,rest=clock<420||clock>=1260;
    const boundary=clock<420?420:clock<1260?1260:1440;
    const end=Math.min(to,t+boundary-clock);
    p.fatigue=clamp(p.fatigue+(end-t)*(rest?-2:1));t=end;
   }
  }else p.fatigue=clamp(p.fatigue+dt*(n.transit?2:1));
  p.socialNeed=clamp(p.socialNeed+dt);
  refreshGoal(n);
 }
}
// At an authored activity opportunity, choose one locally available action.
// No teleportation, invented resources, or changing authored goal definitions.
export function activityChoice(n,candidates){
 if(!n.psychology)return candidates[0];
 const rank=rankGoals(n);
 for(const g of rank){const c=candidates.find(c=>c.goal===g.id);if(c)return c;}
 return null;
}
export function activityExperience(n,goal){
 const p=n.psychology;if(!p)return;
 const mode=p.goals.find(g=>g.id===goal)?.mode;
 if(mode==='rest'){p.fatigue=clamp(p.fatigue-300);p.stress=clamp(p.stress-80);}
 if(mode==='work'){p.fatigue=clamp(p.fatigue+40);p.stress=clamp(p.stress-20);}
 // Social need changes through actual encounters, not mere intention to socialize.
 refreshGoal(n);
}
export function relationshipExperience(n,axis,delta){
 const p=n.psychology;if(!p||!delta)return;
 if(['trust','respect','sympathy','loyalty'].includes(axis)){
  p.stress=clamp(p.stress-delta*5);
  p.caution=Math.max(0,Math.min(100,p.caution-Math.sign(delta)));
 }else if(['fear','suspicion','dislike'].includes(axis)){
  p.stress=clamp(p.stress+delta*5);
  p.caution=Math.max(0,Math.min(100,p.caution+Math.sign(delta)));
 }
 refreshGoal(n);
}
export function meetingExperience(n){
 if(!n.psychology)return;
 n.psychology.socialNeed=clamp(n.psychology.socialNeed-120);
 refreshGoal(n);
}
export function psychologicalReaction(n){
 const p=n.psychology;if(!p)return null;
 const trust=n.relations.trust??0,suspicion=n.relations.suspicion??0,bias=personalityBias(n);
 if(p.stress>=850||suspicion>=60||(p.caution>=80&&trust<=0))return {options:['observe','withdraw'],preferred:'withdraw'};
 const goal=p.goals.find(g=>g.id===p.activeGoal);
 if(p.fatigue>=700&&goal?.mode==='rest')return {options:['observe','withdraw','pursue_goal'],preferred:'pursue_goal'};
 const options=['observe','respond','withdraw','pursue_goal'];
 const preferred=goal?.mode==='work'&&p.persistence+bias.discipline>=65?'pursue_goal':
  goal?.mode==='social'||p.sociability+trust-p.caution-suspicion+bias.openness>=15?'respond':'observe';
 return {options,preferred};
}
export function talkExperience(n,choice){
 const p=n.psychology;if(!p)return;
 if(choice==='respond')meetingExperience(n);
 // Withdrawal alone does not establish hostility or knowledge of player motives.
 refreshGoal(n);
}
