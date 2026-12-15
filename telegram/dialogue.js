// Audited wording variants. Model selection cannot add new facts, actions or promises.
export const NPC_LINES=Object.freeze({
 observe:Object.freeze(['']),
 pursue_goal:Object.freeze(['— Пока не могу поговорить.','— Сейчас я занят.','— Давай поговорим в другой раз.','— Мне нужно закончить свои дела.','— Извини, сейчас не до разговора.']),
 respond:Object.freeze(['— Слушаю тебя.','— О чём хочешь поговорить?','— Здравствуй. Чем могу помочь?','— Расскажи подробнее.','— Что именно тебя интересует?','— Я готов выслушать твой вопрос.','— Привет. Что привело тебя сюда?','— Не за что.','— В чём нужна помощь?','— Хорошо, до встречи.','— Скажи, что случилось.','— Давай начнём с твоего вопроса.','— Снова здравствуй.','— Продолжим разговор.','— Вернёмся к вопросу. Что хочешь уточнить?','— Уточни, какая помощь нужна.','— Слушаю. Что ещё?','— Что хотел узнать?','— Добрый день. Говори.']),
 withdraw:Object.freeze(['— Не сейчас.','— Я не хочу продолжать разговор.','— Пожалуйста, не продолжай.','— Предпочитаю оставить этот разговор.','— Давай на этом остановимся.'])
});
export function npcUtterance(action,variant){
 if(!Object.hasOwn(NPC_LINES,action)||!Number.isInteger(variant)||variant<0||variant>=NPC_LINES[action].length)throw Error('Invalid NPC wording');
 return NPC_LINES[action][variant];
}
