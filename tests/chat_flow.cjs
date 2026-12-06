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
    replaceChildren(...children) { this.children = []; children.forEach(child => this.append(child)); },
    querySelector(selector) {
      if (selector === "[data-personal-voice]") return this.children.find(child => "personalVoice" in (child.dataset || {}));
      return document.querySelector(selector);
    },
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
let switchAccount;
const archive = new Map();
async function accountRequest(path, method = "GET", data) {
  if (path === "/chats" && method === "POST") {
    const chat = { id: "stored-chat", title: "Новый диалог", messages: [], revision: 0 };
    archive.set(chat.id, chat);
    return structuredClone(chat);
  }
  if (path === "/chats") return [...archive.values()];
  const id = path.split("/").at(-1);
  if (method === "DELETE") return archive.delete(id);
  const thread = archive.get(id);
  if (method === "PUT") {
    assert.equal(data.revision, thread.revision);
    Object.assign(thread, structuredClone(data), { title: data.messages[0].content, revision: thread.revision + 1 });
  }
  return structuredClone(thread);
}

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
  window: { location: { search: "" }, confirm: () => true },
  Option: class { constructor(text, value) { Object.assign(this, element(), { text, value, dataset: {} }); } },
  setupAccount: async (_node, callback) => { switchAccount = callback; },
  accountRequest,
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

  await switchAccount({ username: "alice", has_voice: true });
  assert.equal(document.querySelector("#chatArchive").hidden, false);
  assert.ok(voice.children.find(child => child.value === "personal:personal"));
  input.value = "Сохрани этот разговор";
  keydown();
  await tick();
  assert.equal(archive.get("stored-chat").messages[0].content, "Сохрани этот разговор");
  emit({ type: "delta", text: "Готово." });
  emit({ type: "done", truncated: false });
  await tick();
  document.querySelector("#clearChat").click();
  assert.equal(list.children.length, 0);
  const select = document.querySelector("#savedChats");
  select.value = "stored-chat";
  select.change();
  await tick();
  assert.deepEqual(list.children.map(child => child.textContent), ["Вы — Сохрани этот разговор", "Персонаж — Готово."]);
  document.querySelector("#deleteChat").click();
  await tick();
  assert.equal(archive.size, 0);
  assert.equal(list.children.length, 0);
  console.log("Chat: messaging, cancellation and account history lifecycle OK");
})().catch(error => { console.error(error); process.exitCode = 1; });
