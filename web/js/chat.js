import { setupAvatar } from "./mode-avatar.js?v=liner-1";
import { SpeechPlayer } from "./player.js?v=interruptible-1";
import { accountRequest, setupAccount } from "./account.js?v=2";

const avatar = setupAvatar();
const player = new SpeechPlayer({
  onAmplitude: (value) => avatar.setMouthOpen(value),
  onViseme: (shape) => avatar.setViseme(shape),
});
const form = document.querySelector("#chatForm");
const send = form.querySelector("[type=submit]");
const input = document.querySelector("#message");
const status = document.querySelector("#status");
const modelLabel = document.querySelector("#chatModel");
const expression = document.querySelector("#chatEmotion");
const modelSelect = document.querySelector("#chatModelSelect");
const voiceSelect = document.querySelector("#chatVoice");
const voicePreview = document.querySelector("#voicePreview");
const fallbackRow = document.querySelector("#chatFallbackRow");
const fallback = document.querySelector("#chatFallback");
const autoplay = document.querySelector("#chatAutoplay");
const clearChat = document.querySelector("#clearChat");
const continueChat = document.querySelector("#continueChat");
const replay = document.querySelector("#replay");
const list = document.querySelector("#messages");
const accountPanel = document.querySelector("#accountPanel");
const archive = document.querySelector("#chatArchive");
const savedChats = document.querySelector("#savedChats");
const deleteChat = document.querySelector("#deleteChat");
const GUEST_CHAT = "avatar.chat.guest";
const modelNames = {
  "qwen2.5:3b": "Qwen 3B",
  "qwen2.5:1.5b": "Qwen 1.5B · компактная",
  "gemma4:e4b": "Gemma 4 E4B",
  "gemma4:e4b-it-q4_K_M": "Gemma 4 E4B · Q4",
};
const history = [];
let available = false;
const voices = new Map();
let audio;
let busy = false;
let speakingRequest;
let account;
let activeChat;

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Запрос не выполнен.");
  return data;
}

function post(path, body, signal) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

function renderMessage(role, content) {
  const item = document.createElement("li");
  item.textContent = (role === "user" ? "Вы — " : "Персонаж — ") + content;
  list.append(item);
  list.scrollTop = list.scrollHeight;
  return item;
}

function replaceHistory(messages = [], truncated = false) {
  history.length = 0;
  history.push(...messages);
  list.replaceChildren();
  for (const message of history) renderMessage(message.role, message.content);
  stopSpeech();
  avatar.setEmotion("no_emotion");
  audio = null;
  replay.disabled = history.at(-1)?.role !== "assistant";
  clearChat.disabled = !history.length && !activeChat;
  continueChat.hidden = !truncated;
}

async function showSavedChats() {
  const chats = await accountRequest("/chats");
  savedChats.replaceChildren(new Option("Новый диалог", ""));
  for (const chat of chats) savedChats.add(new Option(chat.title, chat.id));
  savedChats.value = activeChat?.id || "";
  deleteChat.disabled = !activeChat;
  return chats;
}

async function openSavedChat(id) {
  activeChat = id ? await accountRequest(`/chats/${id}`) : null;
  replaceHistory(activeChat?.messages, activeChat?.truncated);
  savedChats.value = activeChat?.id || "";
  deleteChat.disabled = !activeChat;
}

function showPersonalVoice(hasVoice) {
  const key = "personal:personal";
  voiceSelect.querySelector('[data-personal-voice]')?.remove();
  voices.delete(key);
  if (!hasVoice) return;
  const option = new Option("Свой голос · F5-TTS", key);
  option.dataset.personalVoice = "";
  voiceSelect.add(option);
  voices.set(key, { engine: "personal", voice: "personal" });
}

async function switchAccount(user) {
  account = user;
  activeChat = null;
  archive.hidden = !user.username;
  showPersonalVoice(user.has_voice);
  if (user.username) {
    replaceHistory();
    const chats = await showSavedChats();
    if (chats.length) await openSavedChat(chats[0].id);
  } else {
    let guest;
    try { guest = JSON.parse(sessionStorage.getItem(GUEST_CHAT)); } catch {}
    replaceHistory(guest?.messages, guest?.truncated);
  }
}

async function saveHistory(messages, truncated, beforeReply = false) {
  if (account?.username) {
    if (!activeChat) activeChat = await accountRequest("/chats", "POST");
    const saved = await accountRequest(`/chats/${activeChat.id}`, "PUT", {
      revision: activeChat.revision, messages, truncated,
    });
    activeChat.revision = saved.revision;
    return;
  }
  if (!beforeReply) {
    try { sessionStorage.setItem(GUEST_CHAT, JSON.stringify({ messages, truncated })); } catch {}
  }
}

function loadVoices(catalog) {
  for (const [engine, label] of [["silero", "Silero · локально"], ["edge", "Edge · через интернет"]]) {
    const group = document.createElement("optgroup");
    group.label = label;
    for (const voice of catalog[engine] || []) {
      const key = `${engine}:${voice.id}`;
      voices.set(key, { engine, voice: voice.id, name: voice.name });
      group.append(new Option(voice.name, key));
    }
    if (group.children.length) voiceSelect.append(group);
  }
  let preferred = "silero:xenia";
  try { preferred = localStorage.getItem("avatar.chat.voice") || preferred; } catch {}
  if (voices.has(preferred)) voiceSelect.value = preferred;
  voiceSelect.disabled = voicePreview.disabled = voices.size === 0;
  fallbackRow.hidden = voices.get(voiceSelect.value)?.engine !== "edge";
}

async function showModel() {
  try {
    const config = await request("/chat/config", { cache: "no-store" });
    loadVoices(config.voices || {});
    for (const model of config.models) {
      modelSelect.add(new Option(modelNames[model] || model, model));
    }
    available = config.models.length > 0;
    modelSelect.value = config.model;
    modelSelect.disabled = send.disabled = !available;
    modelLabel.textContent = available
      ? "Локальная модель Ollama"
      : config.online
        ? "Нет подходящей модели. Проверьте ollama list и обновите страницу после загрузки модели."
        : "Ollama не отвечает. Запустите его и обновите страницу.";
  } catch {
    modelLabel.textContent = "Не удалось загрузить настройки. Перезапустите проект и обновите страницу.";
  }
}

async function streamReply(messages, item) {
  const response = await fetch("/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelSelect.value, messages }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(typeof error.detail === "string" ? error.detail : "Запрос не выполнен.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let result;

  function handle(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "delta") {
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
      text += event.text;
      item.textContent = "Персонаж — " + text;
      if (atBottom) list.scrollTop = list.scrollHeight;
      status.textContent = "Персонаж пишет…";
    }
    if (event.type === "done") result = { text: text.trim(), truncated: event.truncated };
  }

  try {
    while (!result) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        handle(buffer);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      lines.forEach(handle);
    }
    if (!result?.text) throw new Error("Ответ прерван. Можно отправить сообщение ещё раз.");
    return result;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function prepareSpeech(text) {
  return text
    .replace(/!?(?:\[([^\]]+)\])\([^)]+\)/g, "$1")
    .replace(/[#*`_~]/g, "")
    .replace(/\s+/g, " ").trim();
}

function synthesize(text, signal, useEmotion = false) {
  const voice = voices.get(voiceSelect.value);
  if (!voice) throw new Error("Список голосов не загрузился. Обновите страницу.");
  const personal = voice.engine === "personal";
  return post(personal ? "/account/speak" : "/chat/speak", {
    text, engine: personal ? "f5" : voice.engine, voice: voice.voice, fallback: voice.engine === "edge" && fallback.checked,
    emotion: useEmotion && expression.value === "auto" ? null : "no_emotion",
  }, signal);
}

function unlockAudio() {
  try {
    player.ensureContext();
    player.context.resume().catch(() => {});
  } catch {
    // Текстовый ответ остаётся доступным при отключённом звуке.
  }
}

function stopSpeech() {
  speakingRequest?.abort();
  speakingRequest = undefined;
  player.stop();
}

function showError(error) {
  status.textContent = error.name === "NotAllowedError"
    ? "Браузер приостановил звук. Нажмите кнопку прослушивания ещё раз."
    : error.message;
}

async function runSpeech(action) {
  stopSpeech();
  const request = new AbortController();
  speakingRequest = request;
  try {
    await action(request.signal);
  } catch (error) {
    if (!request.signal.aborted) showError(error);
  } finally {
    if (speakingRequest === request) speakingRequest = undefined;
  }
}

function fallbackMessage(result) {
  if (!result.fallback) return "";
  const name = voices.get(`silero:${result.voice}`)?.name;
  return name ? `Edge не ответил. Озвучивает Silero, голос ${name}.` : "Edge не ответил. Озвучивает Silero.";
}

async function voiceReply(signal) {
  const answer = history.at(-1);
  if (answer?.role !== "assistant") return;
  let result = audio;
  if (!result) {
    status.textContent = "Готовлю озвучку…";
    result = await synthesize(prepareSpeech(answer.content), signal, true);
    if (signal.aborted) return;
    if (!result.fallback) audio = result;
  }
  avatar.setEmotion(result.emotion);
  await player.play(result.audio_url, result.duration, signal);
  if (!signal.aborted) {
    status.textContent = fallbackMessage(result) || (continueChat.hidden ? "Ответ готов." : "Ответ достиг лимита длины.");
  }
}

async function run(action) {
  if (busy) return;
  busy = true;
  accountPanel.inert = true;
  savedChats.disabled = deleteChat.disabled = true;
  send.disabled = replay.disabled = expression.disabled = modelSelect.disabled = clearChat.disabled = continueChat.disabled = true;
  voiceSelect.disabled = voicePreview.disabled = true;
  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    busy = expression.disabled = false;
    accountPanel.inert = false;
    savedChats.disabled = false;
    deleteChat.disabled = !activeChat;
    send.disabled = modelSelect.disabled = continueChat.disabled = !available;
    clearChat.disabled = !history.length && !activeChat;
    voiceSelect.disabled = voicePreview.disabled = voices.size === 0;
    replay.disabled = history.at(-1)?.role !== "assistant";
  }
}

function submitMessage(content, fromInput = false) {
  if (!content || send.disabled || busy) return;
  const submittedDraft = fromInput ? input.value : null;
  if (fromInput) input.value = "";
  run(async () => {
    stopSpeech();
    avatar.setEmotion("no_emotion");
    unlockAudio();
    status.textContent = "Персонаж готовит ответ…";
    const user = { role: "user", content };
    const userItem = renderMessage(user.role, user.content);
    const answerItem = renderMessage("assistant", "…");
    let answer;
    let savedUser = false;
    try {
      if (account?.username) {
        await saveHistory([...history, user], false, true);
        savedUser = true;
      }
      const context = [...history.slice(-8), user];
      if (savedUser) history.push(user);
      answer = await streamReply(context, answerItem);
    } catch (error) {
      if (!savedUser) userItem.remove();
      answerItem.remove();
      if (submittedDraft !== null && input.value === "") input.value = submittedDraft;
      throw error;
    }
    if (!savedUser) history.push(user);
    history.push({ role: "assistant", content: answer.text });
    continueChat.hidden = !answer.truncated;
    audio = null;
    status.textContent = answer.truncated ? "Ответ достиг лимита длины." : "Ответ готов.";
    await saveHistory(history, answer.truncated);
    if (account?.username) await showSavedChats();
    if (autoplay.checked) void runSpeech(voiceReply);
  });
}

input.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!send.disabled) form.requestSubmit(send);
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  submitMessage(input.value.trim(), true);
});
continueChat.addEventListener("click", () => {
  submitMessage("Продолжи с места, где остановился.");
});
replay.addEventListener("click", () => {
  unlockAudio();
  void runSpeech(voiceReply);
});
voicePreview.addEventListener("click", () => {
  unlockAudio();
  void runSpeech(async (signal) => {
    status.textContent = "Готовлю пример голоса…";
    const sample = await synthesize("Привет! Давай поболтаем. Расскажи, что у тебя нового?", signal);
    if (signal.aborted) return;
    avatar.setEmotion(sample.emotion);
    await player.play(sample.audio_url, sample.duration, signal);
    if (!signal.aborted) status.textContent = fallbackMessage(sample) || "Этот голос будет использоваться для ответов.";
  });
});
function resetSpeech() {
  if (speakingRequest) status.textContent = "";
  audio = null;
  stopSpeech();
}
voiceSelect.addEventListener("change", () => {
  resetSpeech();
  fallbackRow.hidden = voices.get(voiceSelect.value)?.engine !== "edge";
  try { localStorage.setItem("avatar.chat.voice", voiceSelect.value); } catch {}
});
fallback.addEventListener("change", resetSpeech);
expression.addEventListener("change", () => {
  resetSpeech();
  avatar.setEmotion("no_emotion");
});
clearChat.addEventListener("click", () => {
  activeChat = null;
  replaceHistory();
  savedChats.value = "";
  deleteChat.disabled = true;
  if (!account?.username) {
    try { sessionStorage.removeItem(GUEST_CHAT); } catch {}
  }
  status.textContent = "";
});
savedChats.addEventListener("change", () => {
  const id = savedChats.value;
  void run(async () => { await openSavedChat(id); status.textContent = ""; });
});
deleteChat.addEventListener("click", () => {
  if (!activeChat || !window.confirm("Удалить этот диалог?")) return;
  void run(async () => {
    await accountRequest(`/chats/${activeChat.id}`, "DELETE");
    await openSavedChat("");
    await showSavedChats();
    status.textContent = "Диалог удалён.";
  });
});
const embeddedChat = new URLSearchParams(window.location.search).get("embed") === "1";
if (embeddedChat) {
  document.querySelector(".mode-nav").hidden = true;
  document.body.classList.add("chat-embedded");
}
setupAccount(accountPanel, switchAccount, { offerEntry: !embeddedChat }).then(showModel);
