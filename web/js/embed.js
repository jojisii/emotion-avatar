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

const els = {
  text: $("#textInput"),
  emotionSelect: $("#emotionSelect"),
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
  probMini: $("#probMini"),
  closeBtn: $("#closeBtn"),
};

// запасной список голосов; основной приходит с сервера (/config)
let voiceCatalog = {
  edge: [{ id: "female", name: "Светлана" }, { id: "male", name: "Дмитрий" }],
  silero: [{ id: "baya", name: "Бая" }, { id: "aidar", name: "Айдар" }],
  f5: [],
};
const DEFAULT_VOICE = { edge: "female", silero: "baya", f5: "f5_russian" };
const ENGINE_HINTS = {
  edge: "Edge TTS: облачные голоса. При задержке можно автоматически перейти на Silero.",
  silero: "Silero: русские голоса офлайн, около секунды на фразу.",
  f5: "F5-TTS: локальная модель, клонирует твой голос. Короткая фраза — 10–30 секунд, длинная — до минуты.",
};
const engineParam = ["edge", "silero", "f5"].includes(params.get("engine")) ? params.get("engine") : "silero";

const state = {
  mode: params.get("mode") === "3d" ? "3d" : "2d",
  engine: engineParam,
  voice: params.get("voice") || DEFAULT_VOICE[engineParam],
  wantedVoice: params.get("voice"), // голос из адреса: применится, как только придёт полный каталог
  quality: 24,
  forcedEmotion: EMOTIONS[params.get("emotion")] ? params.get("emotion") : null,
  character2d: CHARACTERS_2D[params.get("avatar")] ? params.get("avatar") : "mika",
  character3d: CHARACTERS_3D[params.get("avatar")] ? params.get("avatar") : "robot",
  busy: false,
  lastUrl: null,
  lastDuration: 0,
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

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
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

function buildMini() {
  els.probMini.innerHTML = PROB_ORDER.map((emotion) => (
    `<i data-emotion="${emotion}" style="--c:${EMOTIONS[emotion].color}"></i>`
  )).join("");
}

function updateMini(probabilities = {}) {
  for (const bar of els.probMini.querySelectorAll("i")) {
    const value = Number(probabilities[bar.dataset.emotion] || 0);
    bar.style.setProperty("--w", `${(value * 100).toFixed(1)}%`);
  }
}

function applyEmotion(emotion, probabilities = null) {
  const info = EMOTIONS[emotion] || EMOTIONS.no_emotion;
  document.documentElement.style.setProperty("--emotion", info.color);
  els.emotionBadge.textContent = info.label;
  avatar2d.setEmotion(emotion);
  avatar3d?.setEmotion(emotion);
  if (probabilities) {
    updateMini(probabilities);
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
  els.characterSelect.innerHTML = Object.values(characterList())
    .map((character) => `<option value="${character.id}">${character.name}</option>`)
    .join("");
  els.characterSelect.value = currentCharacterId();
  updateCharacterName();
}

function setMode(mode) {
  if (mode === "3d" && !avatar3d) {
    setStatus("3D недоступен в этом браузере", true);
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

// список голосов зависит от движка; если прежний голос не подходит — берём первый
function fillVoiceSelect() {
  const voices = voiceCatalog[state.engine] || [];
  els.voiceSelect.innerHTML = voices.map((voice) => `<option value="${voice.id}">${voice.name}</option>`).join("");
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
    console.warn("Не удалось получить список голосов:", error);
  }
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
    setStatus("Введите текст", true);
    els.text.focus();
    return;
  }
  if (state.busy) {
    return;
  }

  // В iframe браузер может разрешить звук только в обработчике клика.
  try {
    player.ensureContext();
    player.context.resume().catch(() => {});
  } catch {
    // Готовую запись можно включить кнопкой плеера.
  }
  setBusy(true, state.engine === "f5" ? "F5 синтезирует, 10–30 секунд…" : "Синтезирую…");
  try {
    const response = await fetch(`${API}/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, engine: state.engine, voice: state.voice, emotion: state.forcedEmotion, nfe_step: state.quality, fallback: els.fallbackChk.checked }),
    });
    const data = await parseResponse(response);
    if (data.fallback) {
      setStatus("Edge не ответил — озвучено Silero");
    }
    applyEmotion(data.emotion, data.emotion_source === "explicit" ? {} : data.probabilities);
    if (data.emotion_source === "explicit") els.emotionBadge.textContent += " · задано";
    state.lastUrl = `${API}${data.audio_url}`;
    state.lastDuration = data.duration || 0;
    els.playBtn.disabled = false;
    els.trackFill.style.width = "0%";
    els.timeLabel.textContent = `0:00 / ${formatTime(state.lastDuration)}`;
    setBusy(false);
    setStatus(`${EMOTIONS[data.emotion]?.label || data.emotion} · ${data.cached ? "кэш" : "готово"}`);

    try {
      await player.play(state.lastUrl, state.lastDuration);
    } catch (error) {
      setStatus("Нажмите ▶, чтобы услышать");
    }
  } catch (error) {
    setBusy(false);
    setStatus(error.message || "Ошибка синтеза", true);
  }
}

async function analyze() {
  const text = els.text.value.trim();
  if (!text) {
    setStatus("Введите текст", true);
    return;
  }
  state.forcedEmotion = null;
  els.emotionSelect.value = "auto";
  setBusy(true, "Определяю эмоцию…");
  try {
    const response = await fetch(`${API}/emotion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await parseResponse(response);
    applyEmotion(data.emotion, data.probabilities);
    setBusy(false);
    const label = EMOTIONS[data.emotion]?.label || data.emotion;
    setStatus(data.decision_reason === "conditional_context"
      ? `${label} · учтён контекст условной фразы`
      : `${label} · ${Math.round(data.confidence * 100)}%`);
  } catch (error) {
    setBusy(false);
    setStatus(error.message || "Ошибка анализа", true);
  }
}

function selectEmotion(emotion) {
  state.forcedEmotion = EMOTIONS[emotion] ? emotion : null;
  els.emotionSelect.value = state.forcedEmotion || "auto";
  player.stop();
  applyEmotion(state.forcedEmotion || "no_emotion", {});
  if (state.forcedEmotion) els.emotionBadge.textContent += " · задано";
}

function init() {
  buildMini();
  setEngine(state.engine);
  setMode(state.mode);
  applyEmotion("no_emotion");
  updateMini({});
  loadVoiceCatalog();

  const emotionParam = EMOTIONS[params.get("emotion")] ? params.get("emotion") : null;
  const textParam = params.get("text");
  if (textParam) {
    els.text.value = textParam;
  } else if (emotionParam) {
    const chip = [...els.examples.querySelectorAll(".chip")].find((item) => item.dataset.emotion === emotionParam);
    if (chip) {
      els.text.value = chip.dataset.text;
    }
  }
  if (emotionParam) {
    selectEmotion(emotionParam);
  }

  if (!avatar3d) {
    const button = els.modeTabs.querySelector('[data-mode="3d"]');
    button.disabled = true;
    button.title = "WebGL недоступен";
  }

  if (window.parent === window) {
    els.closeBtn.hidden = true;
  }

  els.closeBtn.addEventListener("click", () => {
    if (window.parent !== window) {
      window.parent.postMessage({ type: "emotion-avatar:close" }, "*");
    } else {
      document.querySelector(".embed-shell").style.display = "none";
    }
  });

  els.emotionSelect.addEventListener("change", () => selectEmotion(els.emotionSelect.value));

  els.examples.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (chip) {
      selectEmotion(chip.dataset.emotion);
      els.text.value = chip.dataset.text;
      els.text.focus();
    }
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
    const characterId = els.characterSelect.value;
    if (state.mode === "2d") {
      state.character2d = characterId;
      avatar2d.setCharacter(characterId);
    } else {
      state.character3d = characterId;
      avatar3d?.setCharacter(characterId);
    }
    updateCharacterName();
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
      await player.play(state.lastUrl, state.lastDuration);
    }
  });

  els.track.addEventListener("click", (event) => {
    const rect = els.track.getBoundingClientRect();
    player.seek((event.clientX - rect.left) / rect.width);
  });
}

init();
