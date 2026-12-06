const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const nodes = new Map();
function element() {
  return {
    children: [],
    value: "",
    scrollHeight: 500,
    clientHeight: 160,
    scrollTop: 0,
    addEventListener(name, handler) { this[name] = handler; },
    append(child) { child.parent = this; this.children.push(child); },
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
    add(child) { this.append(child); },
    querySelector: selector => document.querySelector(selector),
  };
}

const document = {
  createElement: element,
  querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  },
};
const form = document.querySelector("#chatForm");
const input = document.querySelector("#message");
const continuation = document.querySelector("#continueChat");
const list = document.querySelector("#messages");
const sent = [];
const speechRequests = [];
const played = [];
form.requestSubmit = () => form.submit({ preventDefault() {} });
let emit;
let delaySpeech = false;
let finishSpeech;
let speechSignal;

async function fetch(url, options) {
  if (url === "/chat/config") {
    return Response.json({ model: "qwen2.5:3b", models: ["qwen2.5:3b"], voices: {
      silero: [{ id: "xenia", name: "Ксюша" }, { id: "aidar", name: "Айдар" }],
      edge: [{ id: "male", name: "Дмитрий" }],
    } });
  }
  if (url === "/chat/speak") {
    speechRequests.push(JSON.parse(options.body));
    if (delaySpeech) {
      speechSignal = options.signal;
      return new Promise(resolve => { finishSpeech = resolve; });
    }
    if (speechRequests.at(-1).engine === "edge") {
      return Response.json({ audio_url: "/audio/test.wav", emotion: "no_emotion", duration: 1,
        voice: "aidar", fallback: "edge→silero" });
    }
    return Response.json({ audio_url: "/audio/test.wav", emotion: "no_emotion", duration: 1 });
  }
  assert.equal(url, "/chat/stream");
  sent.push(JSON.parse(options.body));
  const body = new ReadableStream({ start(controller) {
    emit = (event) => {
      controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
      if (event.type === "done") controller.close();
    };
  } });
  return new Response(body);
}

const code = fs.readFileSync("web/js/chat.js", "utf8").replace(/^import .*\n/gm, "");
vm.runInNewContext(code, {
  document, fetch, TextDecoder, URLSearchParams, AbortController,
  window: { location: { search: "" } },
  Option: class {},
  setupAvatar: () => ({ setEmotion() {} }),
  SpeechPlayer: class { stop() {} async play(url) { played.push(url); } },
});

function keydown(options) {
  let prevented = false;
  input.keydown({ key: "Enter", preventDefault() { prevented = true; }, ...options });
  return prevented;
}

const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  await tick();
  input.value = "Расскажи историю";
  assert.equal(keydown({ shiftKey: true }), false);
  assert.equal(keydown({ isComposing: true }), false);
  assert.equal(sent.length, 0);
  assert.equal(keydown(), true);
  assert.equal(sent[0].messages[0].content, "Расскажи историю");
  assert.equal(input.value, "", "the composer clears while the response is still pending");
  keydown();
  assert.equal(sent.length, 1, "Enter while waiting must not send a duplicate");
  list.scrollTop = 40;
  emit({ type: "delta", text: "Начало истории." });
  emit({ type: "done", truncated: true });
  await tick();
  assert.equal(list.scrollTop, 40, "streaming must preserve a user's scroll position above the bottom");
  assert.equal(input.value, "");
  assert.equal(continuation.hidden, false);

  input.value = "Ещё один вопрос, пока черновик";
  continuation.click();
  assert.deepEqual(sent[1].messages.map(({ role, content }) => [role, content]), [
    ["user", "Расскажи историю"],
    ["assistant", "Начало истории."],
    ["user", "Продолжи с места, где остановился."],
  ]);
  const longReply = "Это длинная история. ".repeat(60) + "Конец истории.";
  emit({ type: "delta", text: longReply });
  emit({ type: "done", truncated: false });
  await tick();
  assert.equal(continuation.hidden, true);
  assert.equal(input.value, "Ещё один вопрос, пока черновик");
  document.querySelector("#replay").click();
  await tick();
  assert.equal(speechRequests.length, 1);
  assert.equal(speechRequests[0].text, longReply);
  const voice = document.querySelector("#chatVoice");
  voice.value = "edge:male";
  voice.change();
  assert.equal(document.querySelector("#chatFallbackRow").hidden, false);
  document.querySelector("#chatFallback").checked = true;
  document.querySelector("#replay").click();
  await tick();
  assert.equal(speechRequests[1].fallback, true);
  assert.match(document.querySelector("#status").textContent, /Silero, голос Айдар/);
  delaySpeech = true;
  document.querySelector("#replay").click();
  const previousAudioCount = played.length;
  keydown();
  assert(speechSignal.aborted);
  assert.equal(sent.at(-1).messages.at(-1).content, "Ещё один вопрос, пока черновик");
  finishSpeech(Response.json({ audio_url: "/audio/late.wav", emotion: "no_emotion", duration: 1 }));
  emit({ type: "delta", text: "Следующий ответ." });
  emit({ type: "done", truncated: false });
  await tick();
  assert.equal(played.length, previousAudioCount, "late audio from an earlier turn must not play");
  input.value = "   Черновик для повторной отправки   ";
  keydown();
  assert.equal(input.value, "");
  emit({ type: "error", message: "Модель недоступна" });
  await tick();
  assert.equal(input.value, "   Черновик для повторной отправки   ");
  keydown();
  input.value = "Новый текст во время ожидания";
  emit({ type: "error", message: "Модель недоступна" });
  await tick();
  assert.equal(input.value, "Новый текст во время ожидания");
  console.log("Chat: Enter, Shift+Enter, continuation, speech fallback and cancellation OK");
})().catch(error => { console.error(error); process.exitCode = 1; });
