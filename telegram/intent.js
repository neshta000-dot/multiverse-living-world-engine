// Conservative Russian text adapter. No model receives raw player input.
// Normalization never alters quoted speech. Only the existing engine can
// authorize and execute an action; multi-step requests require clarification.
import {parseFreeAction} from './dynamic.js';
const norm=s=>s.trim().toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[.!?]+$/u,'').trim();
const bad=reason=>({kind:'clarify',reason});
const queries=new Map([['инвентарь','inventory'],['что у меня в инвентаре','inventory'],['что у меня есть','inventory'],['сколько у меня денег','inventory'],['где я','location'],['который час','location'],['сколько времени','location'],['какие задания доступны','quests'],['мои задания','quests'],['задания','quests'],['состояние','status'],['куда могу пойти','routes'],['доступные маршруты','routes'],['что продают','markets'],['рынок','markets'],['мои способности','skills'],['мои техники','skills']]);
const numbers={'одну':1,'один':1,'две':2,'два':2,'три':3,'четыре':4,'пять':5,'шесть':6,'семь':7,'восемь':8,'девять':9,'десять':10,'пятнадцать':15,'двадцать':20,'тридцать':30,'час':1};
export function parseTextIntent(state,raw){
 if(typeof raw!=='string'||raw.length>700||!raw.trim()||/[\r\n\x00-\x1f]/u.test(raw)||/^\s*(?:\/|\[?оос\s*:)/iu.test(raw))return bad('Уточни одно игровое действие.');
 const t=norm(raw),w=state.simulation;
 if(!w||state.storyStatus!=='active')return bad('Нет активного учебного мира.');
 if(queries.has(t))return {kind:'query',query:queries.get(t)};
 // Quoted content is opaque, even when it contains command-like phrases.
 const outside=raw.replace(/«[^»]*»|"[^"]*"/gu,'""');
 if(/[«»]/u.test(outside)||outside.split('"').length%2===0)return bad('Уточни границы реплики.');
 if(/(?:(?:^|\s)(?:затем|потом|после чего|и затем|и потом)(?:\s|$)|;|(?:[.!?]\s+|\s+и\s+)(?:иду|пойду|жду|подожду|говорю|спрашиваю|осматриваюсь|покупаю|продаю|атакую|работаю|изучаю|отдыхаю|исследую|беру|применяю)(?:\s|$))/iu.test(outside))return bad('В сообщении несколько действий. Выполни их по одному: результат первого может изменить дальнейшие возможности.');
 if(w.pending){
  const event=w.events.find(e=>e.id===w.pending);
  const number=/^(?:вариант\s+|выбираю\s+)?(\d{1,2})$/u.exec(t);
  if(number&&event?.options[Number(number[1])-1])return {kind:'choose',option:event.options[Number(number[1])-1].id};
  const choice=/^выбираю (.+)$/u.exec(t);
  return parseFreeAction(state,choice?choice[1]:raw);
 }
 const exact=parseFreeAction(state,raw);
 if(exact.kind!=='clarify')return exact;
 // Explicit speaker + colon is sufficient for unquoted dialogue. The
 // complete utterance is preserved verbatim and not reinterpreted as action.
 const speech=/^(?:говорю|обращаюсь к|спрашиваю|отвечаю)\s+([^:«"\n]+):\s*(.+)$/iu.exec(raw.trim());
 if(speech&&w.combat?.status!=='active'&&!/[«»"]/u.test(speech[2])){
  const matches=w.npcs.filter(n=>n.location===w.location&&!n.transit&&[n.name,...(n.aliases||[])].filter(Boolean).some(a=>norm(a)===norm(speech[1])));
  if(matches.length===1)return {kind:'talk',npc:matches[0].id,words:speech[2]};
  return bad('Укажи имя доступного собеседника.');
 }
 // Explicit first-person acts and limited aliases, not guesses about wishes,
 // hypothetical conditions, negation or unspecified targets.
 // Only fixed low-risk observation aliases accept common spelling mistakes.
 // Never fuzzy-match names, quantities, combat, purchases or player choices.
 let rewritten=t;
 // The repeat marker is an explicit observation, never an instruction to
 // replay the previous action. Re-run all ordinary engine restrictions.
 if(/^(?:снова|вновь|еще раз|повторно)\s+(?:осматриваюсь(?: вокруг| на месте)?|оглядываюсь(?: по сторонам)?|осматриваю (?:окрестности|окресности|окретности|местность)|смотрю вокруг)$/u.test(t)||/^(?:осматриваюсь|оглядываюсь)\s+(?:снова|вновь|еще раз|повторно)$/u.test(t))rewritten='осматриваюсь';
 else if(/^(?:внимательно |медленно )?(?:осматриваю (?:окрестности|окресности|окретности)|осматриваюсь на месте|осматриваю местность|осматриваю окружающую местность|оглядываюсь|оглядываюсь по сторонам|смотрю по сторонам)$/u.test(t))rewritten='осматриваюсь';
 else if(/^(?:изучаю местность|исследую местность|разведываю окрестности|исследую окресности)$/u.test(t))rewritten='исследую окрестности';
 else if(/^жду час$/u.test(t))rewritten='жду 1 час';
 else {
  const wait=/^(?:жду|подожду|ожидаю) (\S+) (минут[уы]?|час(?:а|ов)?)$/u.exec(t);
  if(wait&&Object.hasOwn(numbers,wait[1]))rewritten='жду '+numbers[wait[1]]+' '+wait[2];
  else if(/^направляюсь пешком (?:к|в|на) /u.test(t))rewritten=t.replace(/^направляюсь пешком /u,'иду ')+' пешком';
  else if(/^берусь за задание /u.test(t))rewritten=t.replace(/^берусь за задание /u,'принимаю задание ');
  else if(/^создаю предмет /u.test(t))rewritten=t.replace(/^создаю предмет /u,'изготавливаю ');
  else if(/^беру работу /u.test(t))rewritten=t.replace(/^беру работу /u,'работаю ');
  else if(/^надеваю /u.test(t))rewritten=t.replace(/^надеваю /u,'экипирую ');
 }
 return rewritten!==t?parseFreeAction(state,rewritten):exact;
}

// Explicit chronological connectors only. A bare "и" stays ambiguous.
// Quoted speech is opaque; unquoted speech cannot be part of a sequence.
export function parseTextSequence(raw){
 if(typeof raw!=='string'||raw.length>700||/[\r\n\x00-\x1f]/u.test(raw))return null;
 const parts=[];let from=0;
 const tokens=/«[^»]*»|"[^"]*"|;\s*|(?:,\s*|\s+)(?:а\s+затем|и\s+затем|и\s+потом|затем|потом|после чего)\s+/giu;
 for(const m of raw.matchAll(tokens)){
  if(m[0].startsWith('«')||m[0].startsWith('"'))continue;
  parts.push(raw.slice(from,m.index).trim());from=m.index+m[0].length;
 }
 if(!parts.length)return null;
 parts.push(raw.slice(from).trim());
 parts[0]=parts[0].replace(/^сначала\s+/iu,'');
 if(parts.length>3||parts.some(p=>!p||/[«»"]/u.test(p.replace(/«[^»]*»|"[^"]*"/gu,''))))return bad('Укажи от двух до трёх отдельных действий, без незаконченных реплик.');
 if(parts.some(p=>p.includes(':')&&!/^(?:говорю|обращаюсь к|спрашиваю|отвечаю)\s+[^:]+:\s*(?:«[^»]+»|"[^"]+")\s*[.!?]?$/iu.test(p)))return bad('В цепочке заключи реплику NPC в кавычки.');
 return {kind:'sequence',steps:parts};
}
export function sequenceStep(state,raw){
 if(state.simulation.pending||state.simulation.combat?.status==='active')return bad('Сначала требуется отдельное решение игрока.');
 const input=parseTextIntent(state,raw);
 if(!['observe','wait','explore','move','talk'].includes(input.kind))return bad('В цепочке доступны осмотр, ожидание, исследование, путь и разговор. Остальные действия выполняй отдельно.');
 return input;
}
