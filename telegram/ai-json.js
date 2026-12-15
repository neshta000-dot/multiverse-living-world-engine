// Structured, bounded model requests; provider responses never become player text.
export const AI_MODEL='@cf/meta/llama-3.3-70b-instruct-fp8-fast';
class AIResponseError extends Error {
 constructor(reason){super('Workers AI: '+reason);this.reason=reason}
}
const reject=reason=>{throw new AIResponseError(reason)};
function providerReason(e){
 const status=Number(e?.status??e?.statusCode);
 const message=String(e?.message??'');
 if(status===429||/quota|rate.limit|neurons|daily limit/i.test(message))return 'quota';
 if(status===401||status===403)return 'access';
 if(/json.mode|json.schema|structured.output/i.test(message))return 'format';
 return 'service';
}
export function aiFailureText(reason){
 return ({
 binding:'Привязка Workers AI отсутствует.',
 quota:'Workers AI сообщил об ограничении квоты или частоты запросов.',
 access:'Workers AI отклонил доступ.',
 service:'Запрос Workers AI завершился ошибкой сервиса или модели.',
 empty:'Workers AI вернул пустой ответ.',
 format:'Workers AI не вернул корректный JSON.',
 schema:'Ответ Workers AI не соответствует разрешённым полям и значениям.'
 })[reason]||'Workers AI не вернул допустимый ответ.';
}
export async function requestAIJson(ai,{system,user,schema,validate,maxTokens=128}){
 if(typeof ai?.run!=='function')reject('binding');
 let result;
 try{
  result=await ai.run(AI_MODEL,{
   messages:[{role:'system',content:system},{role:'user',content:user}],
   response_format:{type:'json_schema',json_schema:schema},
   max_tokens:maxTokens
  });
 }catch(e){reject(providerReason(e))}
 let obj=result?.response;
 if(obj==null||typeof obj==='string'&&!obj.trim())reject('empty');
 if(typeof obj==='string'){
  let input=obj.trim();
  const fenced=input.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/i);
  if(fenced)input=fenced[1].trim();
  try{obj=JSON.parse(input)}catch{reject('format')}
 }
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||!validate(obj))reject('schema');
 return obj;
}

// Free text is used only by the non-canonical synthetic prose preview. Do not
// request structured decoding for prose; raw provider text stays internal.
export async function requestAIText(ai,{system,user,maxTokens=280,temperature=0.35}){
 if(typeof ai?.run!=='function')reject('binding');
 let result;
 try{
  result=await ai.run(AI_MODEL,{messages:[{role:'system',content:system},{role:'user',content:user}],max_tokens:maxTokens,temperature});
 }catch(e){reject(providerReason(e))}
 if(['length','max_tokens'].includes(result?.finish_reason))reject('truncated');
 const raw=result?.response;
 if(raw==null||typeof raw==='string'&&!raw.trim())reject('empty');
 if(typeof raw!=='string')reject('format');
 if(raw.length>1200)reject('quality');
 return raw.trim();
}
