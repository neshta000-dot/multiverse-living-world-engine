// Audited wording variants. Model selection cannot add new facts, actions or promises.
export const NPC_LINES=Object.freeze({
 observe:Object.freeze(['']),
 pursue_goal:Object.freeze(['— Пока не могу поговорить.','— Сейчас я занят.']),
 respond:Object.freeze(['— Слушаю тебя.','— О чём хочешь поговорить?']),
 withdraw:Object.freeze(['— Не сейчас.','— Я не хочу продолжать разговор.'])
});
export function npcUtterance(action,variant){
 if(!Object.hasOwn(NPC_LINES,action)||!Number.isInteger(variant)||variant<0||variant>=NPC_LINES[action].length)throw Error('Invalid NPC wording');
 return NPC_LINES[action][variant];
}
