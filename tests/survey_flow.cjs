// Проверка сценария ошибки/повтора/восстановления без внешних сервисов.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const store = new Map();
function element() {
  const classes = new Set(['hidden']);
  return { disabled: false, textContent: '', innerHTML: '', style: {}, dataset: {},
    classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x) },
    querySelectorAll: () => [], parentElement: {classList: {add() {}, remove() {}}} };
}
function setup(failFirst) {
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const scales = ['mos_voice', 'mos_match', 'mos_avatar'].map(key => ({...element(), dataset: {key}}));
  let calls = [], synthesisCount = 0;
  class Avatar { setCharacter() {} setEmotion() {} setMouthOpen() {} setViseme() {} }
  class Player { async play() {} stop() {} }
  const context = {
    console, URLSearchParams, Math, JSON,
    crypto: {randomUUID: () => 'participant-test'},
    location: {search: '?engines=silero', origin: 'http://localhost'},
    localStorage: {getItem: key => store.get(key) || null, setItem: (key,v) => store.set(key,v), removeItem: key => store.delete(key)},
    document: {querySelector: get, querySelectorAll: selector => selector === '.scale' ? scales : []},
    Avatar2D: Avatar, CHARACTERS_2D: {mika: {}}, SpeechPlayer: Player, window: {},
    fetch: async (url, options) => {
      const body = JSON.parse(options.body); calls.push({url,body});
      if (url === '/survey/response') return {ok: true, json: async()=>({ok:true})};
      synthesisCount++;
      if (failFirst && synthesisCount === 1) return {ok:false,json:async()=>({detail:'test unavailable'})};
      return {ok:true,json:async()=>({audio_url:'/audio/test.wav',duration:1,engine:body.engine,voice:body.voice})};
    },
  };
  let script = fs.readFileSync('web/survey.html','utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  script = script.replace(/^import .*;$/gm,'');
  vm.runInNewContext(script, context);
  return {get,scales,calls,context};
}
const flush = async () => { for(let i=0;i<6;i++) await new Promise(resolve=>setImmediate(resolve)); };
(async()=>{
  const first = setup(true);
  first.get('#startBtn').onclick(); await flush();
  assert.equal(first.get('#recovery').classList.contains('hidden'),false);
  first.get('#retryBtn').onclick(); await flush();
  assert.equal(first.get('#recovery').classList.contains('hidden'),true);
  assert.equal(first.get('#playBtn').disabled,false);
  first.get('#emoOpts').onclick({target:{closest:()=>({dataset:{e:'joy'}})}});
  for(const scale of first.scales) scale.onclick({target:{closest:()=>({dataset:{n:'4'}})}});
  await first.get('#submitBtn').onclick(); await flush();
  assert.equal(first.calls.find(call=>call.url==='/survey/response').body.trial,0);
  assert.equal(JSON.parse(store.get('emotion-avatar-survey-v2')).index,1);
  const second = setup(false);
  second.get('#startBtn').onclick(); await flush();
  assert.equal(second.calls[0].body.text,second.context.window.__survey.trials[1].text);
  // После неудачной загрузки пропуск должен перейти к следующей пробе.
  store.clear();
  const third = setup(true);
  third.get('#startBtn').onclick(); await flush();
  third.get('#skipBtn').onclick(); await flush();
  assert.equal(JSON.parse(store.get('emotion-avatar-survey-v2')).index,1);
  assert.equal(third.get('#playBtn').disabled,false);
  console.log('Survey retry, skip and progress restoration: OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
