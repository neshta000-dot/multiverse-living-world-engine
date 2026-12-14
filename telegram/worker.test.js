import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.js';

test('secure setup and test menu with mocked services', async () => {
  const root='https://multiverse-living-world.sulimps5.workers.dev';
  const env={
    TELEGRAM_BOT_TOKEN:'synthetic-test-token',
    SETUP_SECRET:'synthetic-test-only-secret-123456789',
    DB:{prepare:()=>({first:async()=>({ok:1})})},
    AI:{run:async()=>({response:'OK'})}
  };
  const log=[];
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>{
    const method=url.split('/').pop();
    log.push([method,JSON.parse(opts.body)]);
    return Response.json({ok:true,result:method==='getMe'
      ?{username:'MultiverseLivingWorldBot'}
      :method==='getWebhookInfo'?{url:root+'/telegram'}:true});
  };
  try {
    assert.equal((await worker.fetch(new Request(root+'/telegram',{method:'POST'}),env)).status,403);
    assert.equal((await worker.fetch(new Request(root+'/setup',{method:'POST',body:new URLSearchParams({secret:'wrong'})}),env)).status,403);
    const setup=await worker.fetch(new Request(root+'/setup',{method:'POST',body:new URLSearchParams({secret:env.SETUP_SECRET})}),env);
    assert.match(await setup.text(),/Telegram: OK\nDB: OK\nAI: OK/);
    const hook=log.find(x=>x[0]==='setWebhook')[1];
    assert.equal(hook.secret_token.length,64);
    const update=await worker.fetch(new Request(root+'/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({message:{chat:{type:'private',id:123},text:'/start'}})}),env);
    assert.equal(update.status,200);
    assert.equal(log.at(-1)[1].reply_markup.inline_keyboard.length,7);
    assert.match(log.at(-1)[1].text,/РЕЖИМ ОЖИДАНИЯ/);
    assert.equal((await worker.fetch(new Request('https://untrusted.example/setup'),env)).status,404);
  } finally { globalThis.fetch=oldFetch; }
});
