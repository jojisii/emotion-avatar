import { Avatar2D, CHARACTERS_2D } from "./avatar2d.js?v=liner-1";
import { Avatar3D, CHARACTERS_3D } from "./avatar3d.js";
import { SpeechPlayer } from "./player.js";

const API = location.origin;

const EMOTIONS = {
  no_emotion: { label: "Нейтрально", color: "#8b95a8" },
  joy: { label: "Радость", color: "#ffb347" },
  sadness: { label: "Грусть", color: "#5aa9ff" },
  surprise: { label: "Удивление", color: "#b78cff" },
  fear: { label: "Страх", color: "#64d6c4" },
  anger: { label: "Злость", color: "#ff5d6c" },
};

const PROB_ORDER = ["joy", "sadness", "surprise", "fear", "anger", "no_emotion"];

const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"></path></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"></path></svg>';

const $ = (selector) => document.querySelector(selector);
const params = new URLSearchParams(location.search);

// запасной список голосов на случай, если /config недоступен; основной приходит с сервера
let voiceCatalog = {
  edge: [{ id: "female", name: "Светлана" }, { id: "male", name: "Дмитрий" }],
  silero: [{ id: "baya", name: "Бая" }, { id: "aidar", name: "Айдар" }],
  f5: [],
};
const DEFAULT_VOICE = { edge: "female", silero: "baya", f5: "f5_russian" };
const ENGINE_NAMES = { edge: "Edge TTS", silero: "Silero", f5: "F5-TTS" };
const ENGINE_HINTS = {
  edge: "Edge TTS: облачные голоса Microsoft. Если синтез не завершится за 5 секунд, можно автоматически перейти на Silero.",
  silero: "Silero: русские голоса, работают офлайн на вашем компьютере, около секунды на фразу. Эмоция задаётся темпом и высотой.",
  f5: "F5-TTS: локальная русская модель, клонирует твой голос по референсам. На M3 Pro короткая фраза — 10–30 секунд, длинный текст — до минуты; повторные фразы берутся из кэша.",
};

const state = {
  forcedEmotion: null,
  mode: "2d",
  engine: "silero",
  voice: "baya",
  quality: 24,
  character2d: "mika",
  character3d: "robot",
  busy: false,
  lastResult: null,
  lastUrl: null,
};

const els = {
  text: $("#textInput"),
  emotionSelect: $("#emotionSelect"),
  charCount: $("#charCount"),
  examples: $("#examples"),
  engineTabs: $("#engineTabs"),
  voiceRow: $("#voiceRow"),
  voiceSelect: $("#voiceSelect"),
  fallbackRow: $("#fallbackRow"),
  fallbackChk: $("#fallbackChk"),
  qualityRow: $("#qualityRow"),
  qualitySelect: $("#qualitySelect"),
  characterSelect: $("#characterSelect"),
  speakBtn: $("#speakBtn"),
  analyzeBtn: $("#analyzeBtn"),
  spinner: $("#spinner"),
  statusText: $("#statusText"),
  status: $("#status"),
  engineHint: $("#engineHint"),
  modeTabs: $("#modeTabs"),
  emotionBadge: $("#emotionBadge"),
  avatar2d: $("#avatar2d"),
  avatar3dCanvas: $("#avatar3d"),
  characterName: $("#characterName"),
  stage: $("#stage"),
  playBtn: $("#playBtn"),
  track: $("#track"),
  trackFill: $("#trackFill"),
  timeLabel: $("#timeLabel"),
  downloadLink: $("#downloadLink"),
  confidenceValue: $("#confidenceValue"),
  modelEmotion: $("#modelEmotion"),
  analysisHint: $("#analysisHint"),
  probs: $("#probs"),
  metaEngine: $("#metaEngine"),
  metaVoice: $("#metaVoice"),
  metaDuration: $("#metaDuration"),
  metaLatency: $("#metaLatency"),
  embedCode: $("#embedCode"),
  copyScript: $("#copyScript"),
  copyIframe: $("#copyIframe"),
  toast: $("#toast"),
};

const avatar2d = new Avatar2D(els.avatar2d, state.character2d);

let avatar3d = null;
try {
  avatar3d = new Avatar3D(els.avatar3dCanvas, state.character3d);
} catch (error) {
  console.warn("3D-аватар недоступен:", error);
}

const player = new SpeechPlayer({
  onAmplitude(value) {
    avatar2d.setMouthOpen(value);
    avatar3d?.setMouthOpen(value);
  },
  onViseme(shape) {
    avatar2d.setViseme(shape);
    avatar3d?.setViseme(shape);
  },
  onProgress(current, duration) {
    const ratio = duration > 0 ? Math.min(1, current / duration) : 0;
    els.trackFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    els.timeLabel.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
  },
  onState(playing) {
    els.playBtn.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
    els.stage.classList.toggle("speaking", playing);
    if (playing) {
      setStatus("Говорю…");
    }
  },
  onEnded() {
    setStatus("Готово");
  },
});

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 5200);
}

function setStatus(message, isError = false) {
  els.statusText.textContent = message;
  els.status.classList.toggle("error", isError);
}

function setBusy(busy, message = "") {
  state.busy = busy;
  els.spinner.hidden = !busy;
  els.speakBtn.disabled = busy;
  els.analyzeBtn.disabled = busy;
  els.emotionSelect.disabled = busy;
  if (message) {
    setStatus(message);
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function buildProbabilities() {
  els.probs.innerHTML = PROB_ORDER.map((emotion) => `
    <div class="prob" data-emotion="${emotion}" style="--prob:${EMOTIONS[emotion].color}">
      <span class="prob-name">${EMOTIONS[emotion].label}</span>
      <div class="prob-track"><div class="prob-fill"></div></div>
      <span class="prob-value">0%</span>
    </div>`).join("");
}

function updateProbabilities(probabilities = {}) {
  for (const row of els.probs.querySelectorAll(".prob")) {
    const emotion = row.dataset.emotion;
    const value = Number(probabilities[emotion] || 0);
    row.querySelector(".prob-fill").style.width = `${(value * 100).toFixed(1)}%`;
    row.querySelector(".prob-value").textContent = `${(value * 100).toFixed(1)}%`;
  }
}

function applyEmotion(emotion, confidence = null, probabilities = null) {
  const info = EMOTIONS[emotion] || EMOTIONS.no_emotion;
  document.documentElement.style.setProperty("--emotion", info.color);
  els.emotionBadge.textContent = info.label;
  avatar2d.setEmotion(emotion);
  avatar3d?.setEmotion(emotion);
}

let analysisRequest = 0;
function showAnalysis(data) {
  const predicted = data.raw_emotion || data.emotion;
  const confidence = data.raw_confidence ?? data.confidence;
  els.modelEmotion.textContent = `Модель: ${EMOTIONS[predicted]?.label || predicted}`;
  els.confidenceValue.textContent = confidence == null ? "Нет оценки" : `${Math.round(confidence * 100)}%`;
  updateProbabilities(data.probabilities || {});
  if (data.decision_reason === "conditional_context") {
    els.analysisHint.textContent = "В конце описано возможное последствие. Основная часть звучит нейтрально, поэтому автоматическая озвучка спокойная.";
  } else if (data.threshold_applied) {
    els.analysisHint.textContent = "Оценка ниже порога. Автоматическая озвучка использует нейтральную эмоцию.";
  } else {
    els.analysisHint.textContent = "Это оценки модели по тексту. Эмоцию озвучки можно задать вручную.";
  }
}
async function refreshAnalysis(text) {
  const request = ++analysisRequest;
  if (!text.trim()) {
    els.modelEmotion.textContent = "Анализ ещё не выполнен";
    els.confidenceValue.textContent = "Нет текста";
    updateProbabilities({});
    return;
  }
  els.modelEmotion.textContent = "Анализирую текст…";
  els.confidenceValue.textContent = "Считаю…";
  try {
    const data = await parseResponse(await fetch(`${API}/emotion`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
    }));
    if (request === analysisRequest) showAnalysis(data);
  } catch (error) {
    if (request !== analysisRequest) return;
    els.modelEmotion.textContent = "Анализ недоступен";
    els.confidenceValue.textContent = "Нет ответа";
    els.analysisHint.textContent = error.message || "Проверьте, запущен ли сервер.";
    updateProbabilities({});
  }
}

function characterList() {
  return state.mode === "2d" ? CHARACTERS_2D : CHARACTERS_3D;
}

function currentCharacterId() {
  return state.mode === "2d" ? state.character2d : state.character3d;
}

function updateCharacterName() {
  const character = characterList()[currentCharacterId()];
  els.characterName.innerHTML = `<span class="speaking-dot"></span>${character ? character.name : ""}`;
}

function fillCharacterSelect() {
  const list = characterList();
  els.characterSelect.innerHTML = Object.values(list)
    .map((character) => `<option value="${character.id}">${character.name}</option>`)
    .join("");
  els.characterSelect.value = currentCharacterId();
  updateCharacterName();
}

function setCharacter(characterId) {
  if (state.mode === "2d") {
    state.character2d = characterId;
    avatar2d.setCharacter(characterId);
  } else {
    state.character3d = characterId;
    avatar3d?.setCharacter(characterId);
  }
  updateCharacterName();
}

function setMode(mode) {
  if (mode === "3d" && !avatar3d) {
    showToast("WebGL недоступен в этом браузере — 3D-персонаж не загрузился.");
    return;
  }
  state.mode = mode;
  for (const button of els.modeTabs.querySelectorAll("button")) {
    button.classList.toggle("active", button.dataset.mode === mode);
  }
  els.avatar2d.hidden = mode !== "2d";
  els.avatar3dCanvas.hidden = mode !== "3d";
  fillCharacterSelect();
  if (mode === "3d") {
    setTimeout(() => avatar3d?.resize(), 40);
  }
}

function setEngine(engine) {
  state.engine = engine;
  for (const button of els.engineTabs.querySelectorAll("button")) {
    button.classList.toggle("active", button.dataset.engine === engine);
  }
  const isF5 = engine === "f5";
  els.voiceRow.hidden = isF5;
  els.fallbackRow.hidden = engine !== "edge";
  els.qualityRow.hidden = !isF5;
  els.engineHint.textContent = ENGINE_HINTS[engine] || "";
  fillVoiceSelect();
}

// заполняем список голосов для текущего движка; если прежний голос не подходит — берём первый
function fillVoiceSelect() {
  const voices = voiceCatalog[state.engine] || [];
  els.voiceSelect.innerHTML = voices
    .map((voice) => `<option value="${voice.id}">${voice.name}${voice.note ? " — " + voice.note : ""}</option>`)
    .join("");
  const ids = voices.map((voice) => voice.id);
  const wanted = [state.wantedVoice, state.voice].find((id) => ids.includes(id)) || ids[0] || DEFAULT_VOICE[state.engine];
  state.voice = wanted;
  els.voiceSelect.value = wanted;
}

async function loadVoiceCatalog() {
  try {
    const config = await parseResponse(await fetch(`${API}/config`));
    if (config.voice_catalog) {
      voiceCatalog = config.voice_catalog;
      fillVoiceSelect();
    }
  } catch (error) {
    console.warn("Не удалось получить список голосов, использую запасной:", error);
  }
}

function engineLabel(engine) {
  return ENGINE_NAMES[engine] || engine;
}

function voiceLabel(data) {
  if (data.engine === "f5") {
    return "Мой голос (F5)";
  }
  const voices = voiceCatalog[data.engine] || [];
  // сервер отдаёт для Edge полное имя голоса, поэтому ищем и по id, и по выбранному в списке
  const found = voices.find((voice) => voice.id === data.voice) || voices.find((voice) => voice.id === state.voice);
  return found ? found.name : data.voice;
}

function updateMeta(data) {
  els.metaEngine.textContent = engineLabel(data.engine);
  els.metaVoice.textContent = voiceLabel(data);
  els.metaDuration.textContent = `${Number(data.duration || 0).toFixed(1)} с`;
  els.metaLatency.textContent = `${Number(data.latency || 0).toFixed(2)} с${data.cached ? " · кэш" : ""}`;
}

function setAudio(data) {
  state.lastUrl = `${API}${data.audio_url}`;
  els.playBtn.disabled = false;
  els.trackFill.style.width = "0%";
  els.timeLabel.textContent = `0:00 / ${formatTime(data.duration)}`;
  els.downloadLink.hidden = false;
  els.downloadLink.href = state.lastUrl;
  const extension = data.audio_url.endsWith(".wav") ? "wav" : "mp3";
  els.downloadLink.download = `avatar-${data.emotion}.${extension}`;
}

async function parseResponse(response) {
  const raw = await response.text();
  let data = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch (error) {
    data = { detail: raw };
  }
  if (!response.ok) {
    let detail = data.detail || `Ошибка ${response.status}`;
    if (Array.isArray(detail)) {
      detail = detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
    }
    throw new Error(detail);
  }
  return data;
}

async function speak() {
  const text = els.text.value.trim();
  if (!text) {
    showToast("Введите текст для озвучки.");
    els.text.focus();
    return;
  }
  if (state.busy) {
    return;
  }

  setBusy(
    true,
    state.engine === "f5"
      ? "F5-TTS синтезирует речь. Короткая фраза — 10–30 секунд, длинная — до минуты…"
      : state.engine === "silero"
        ? "Silero синтезирует речь (первый запуск загружает модель)…"
        : "Синтезирую речь…",
  );

  try {
    const response = await fetch(`${API}/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        emotion: state.forcedEmotion,
        engine: state.engine,
        voice: state.voice,
        nfe_step: state.quality,
        fallback: els.fallbackChk.checked,
      }),
    });
    const data = await parseResponse(response);

    state.lastResult = data;
    if (data.fallback) {
      showToast("Edge TTS не ответил — озвучено локальным Silero.");
    }
    applyEmotion(data.emotion, data.confidence, data.emotion_source === "explicit" ? {} : data.probabilities);
    if (data.emotion_source === "explicit") els.emotionBadge.textContent += " · задано";
    if (data.detection) { ++analysisRequest; showAnalysis(data.detection); }
    else if (data.emotion_source === "explicit") refreshAnalysis(text);
    else { ++analysisRequest; showAnalysis(data); }
    updateMeta(data);
    setAudio(data);
    setBusy(false);
    setStatus(
      `${EMOTIONS[data.emotion]?.label || data.emotion} · ${data.cached ? "из кэша" : "сгенерировано"} за ${Number(data.latency).toFixed(2)} с`,
    );

    try {
      await player.play(state.lastUrl, data.duration);
    } catch (error) {
      setStatus("Аудио готово, но браузер заблокировал автозапуск. Нажмите ▶.");
    }
  } catch (error) {
    setBusy(false);
    const hint = state.engine === "edge" ? " Нажмите «Озвучить» ещё раз или включите переход на Silero." : "";
    setStatus((error.message || "Не удалось получить ответ от сервера.") + hint, true);
    showToast((error.message || "Не удалось получить ответ от сервера.") + hint);
  }
}

async function analyze() {
  const text = els.text.value.trim();
  if (!text) {
    showToast("Введите текст для анализа.");
    els.text.focus();
    return;
  }
  if (state.busy) {
    return;
  }

  state.forcedEmotion = null;
  els.emotionSelect.value = "auto";
  setBusy(true, "Определяю эмоцию текста…");
  try {
    const response = await fetch(`${API}/emotion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await parseResponse(response);
    applyEmotion(data.emotion, data.confidence, data.probabilities);
    ++analysisRequest;
    showAnalysis(data);
    setBusy(false);
    const predicted = data.raw_emotion || data.emotion;
    const score = data.raw_confidence ?? data.confidence;
    const applied = data.emotion !== predicted ? ` · озвучка: ${EMOTIONS[data.emotion]?.label || data.emotion}` : "";
    setStatus(`Модель: ${EMOTIONS[predicted]?.label || predicted} · оценка ${Math.round(score * 100)}%${applied}`);
  } catch (error) {
    setBusy(false);
    setStatus(error.message || "Ошибка анализа.", true);
    showToast(error.message || "Ошибка анализа.");
  }
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} скопирован в буфер обмена.`);
  } catch (error) {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    try {
      document.execCommand("copy");
      showToast(`${label} скопирован в буфер обмена.`);
    } catch (fallbackError) {
      showToast("Не удалось скопировать — выделите код вручную.");
    }
    helper.remove();
  }
}

function selectEmotion(emotion) {
  state.forcedEmotion = EMOTIONS[emotion] ? emotion : null;
  els.emotionSelect.value = state.forcedEmotion || "auto";
  player.stop();
  applyEmotion(state.forcedEmotion || "no_emotion", null, {});
  if (state.forcedEmotion) els.emotionBadge.textContent += " · задано";
  refreshAnalysis(els.text.value);
}

function init() {
  const modeParam = params.get("mode") === "3d" ? "3d" : "2d";
  const characterParam = params.get("character");
  if (characterParam && CHARACTERS_2D[characterParam]) {
    state.character2d = characterParam;
  }
  if (characterParam && CHARACTERS_3D[characterParam]) {
    state.character3d = characterParam;
  }
  const engineParam = ["edge", "silero", "f5"].includes(params.get("engine")) ? params.get("engine") : "silero";
  const voiceParam = params.get("voice") || DEFAULT_VOICE[engineParam];
  state.voice = voiceParam;
  state.wantedVoice = voiceParam; // голос из адреса; применится, как только придёт полный каталог голосов
  const emotionParam = EMOTIONS[params.get("emotion")] ? params.get("emotion") : null;
  const textParam = params.get("text");

  buildProbabilities();
  setEngine(engineParam);
  setMode(modeParam);
  avatar2d.setCharacter(state.character2d);
  avatar3d?.setCharacter(state.character3d);
  applyEmotion("no_emotion");
  updateProbabilities({});

  if (textParam) {
    els.text.value = textParam;
  } else if (emotionParam) {
    const chip = [...els.examples.querySelectorAll(".chip")].find((item) => item.dataset.emotion === emotionParam);
    if (chip) {
      els.text.value = chip.dataset.text;
    }
  }
  els.charCount.textContent = els.text.value.length;
  loadVoiceCatalog();
  if (!emotionParam) refreshAnalysis(els.text.value);
  if (emotionParam) {
    selectEmotion(emotionParam);
  }

  const mouthParam = Number(params.get("mouth"));
  if (Number.isFinite(mouthParam) && mouthParam >= 0) {
    avatar2d.setMouthOpen(mouthParam);
    avatar3d?.setMouthOpen(mouthParam);
  }

  if (!avatar3d) {
    const button = els.modeTabs.querySelector('[data-mode="3d"]');
    button.disabled = true;
    button.title = "WebGL недоступен";
  }

  const scriptCode = `<script src="${API}/widget.js"></script>`;
  els.embedCode.textContent = scriptCode;

  let analysisTimer;
  els.text.addEventListener("input", () => {
    els.charCount.textContent = els.text.value.length;
    ++analysisRequest;
    els.modelEmotion.textContent = "Текст изменён — обновляю анализ…";
    els.confidenceValue.textContent = "Считаю…";
    updateProbabilities({});
    clearTimeout(analysisTimer);
    analysisTimer = setTimeout(() => refreshAnalysis(els.text.value), 400);
  });
  els.charCount.textContent = els.text.value.length;

  els.emotionSelect.addEventListener("change", () => selectEmotion(els.emotionSelect.value));

  els.examples.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip) {
      return;
    }
    els.text.value = chip.dataset.text;
    selectEmotion(chip.dataset.emotion);
    els.charCount.textContent = els.text.value.length;
    els.text.focus();
  });

  els.engineTabs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-engine]");
    if (button) {
      setEngine(button.dataset.engine);
    }
  });

  els.modeTabs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mode]");
    if (button) {
      setMode(button.dataset.mode);
    }
  });

  els.voiceSelect.addEventListener("change", () => {
    state.voice = els.voiceSelect.value;
    state.wantedVoice = null;
  });

  els.qualitySelect.addEventListener("change", () => {
    state.quality = Number(els.qualitySelect.value);
  });

  els.characterSelect.addEventListener("change", () => {
    setCharacter(els.characterSelect.value);
  });

  els.speakBtn.addEventListener("click", speak);
  els.analyzeBtn.addEventListener("click", analyze);

  els.playBtn.addEventListener("click", async () => {
    if (state.busy) {
      return;
    }
    if (player.hasAudio) {
      await player.toggle();
    } else if (state.lastUrl) {
      await player.play(state.lastUrl, state.lastResult?.duration || 0);
    }
  });

  els.track.addEventListener("click", (event) => {
    const rect = els.track.getBoundingClientRect();
    player.seek((event.clientX - rect.left) / rect.width);
  });

  els.copyScript.addEventListener("click", () => copyText(scriptCode, "Скрипт"));
  els.copyIframe.addEventListener("click", () => copyText(
    `<iframe src="${API}/embed" width="380" height="640" style="border:0;border-radius:20px" title="Эмоциональный аватар"></iframe>`,
    "iframe-код",
  ));

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      speak();
    }
  });

  window.__emotionAvatar = { avatar2d, avatar3d, player, state, applyEmotion, emotionLabel: (key) => EMOTIONS[key]?.label };
}

init();
