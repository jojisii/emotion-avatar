import { setupAvatar } from "./mode-avatar.js?v=liner-1";
import { VisemeClassifier } from "./visemes.js";
import { setupLiveCamera } from "./live-camera.js?v=camera-8";
import { attachStreamWindow } from "./live-output.js?v=camera-1";
import { setupAccount } from "./account.js?v=2";

const status = document.querySelector("#status");
let avatar;
try {
  avatar = setupAvatar();
} catch (error) {
  status.textContent = "Персонаж не загрузился. Обновите страницу и проверьте консоль браузера.";
  throw error;
}
setupLiveCamera(avatar);
attachStreamWindow(avatar);
setupAccount(document.querySelector("#accountPanel"));
const classifier = new VisemeClassifier();
const button = document.querySelector("#mic");
const preview = document.querySelector("#previewMouth");
const present = document.querySelector("#present");
const stage = document.querySelector("#liveStage");
const leaveFullscreen = document.querySelector("#leaveFullscreen");
const level = document.querySelector("#micLevel");
const speechState = document.querySelector("#speechState");
const sensitivity = document.querySelector("#micGain");
const deviceSelect = document.querySelector("#micDevice");
const media = navigator.mediaDevices;
let stream, context, frame, previewFrame;
let generation = 0;

function hasVoicePeriod(wave, sampleRate) {
  const step = Math.max(1, Math.floor(sampleRate / 12000));
  // Сравниваем сигнал с его копией, сдвинутой на возможный период голоса.
  const firstLag = Math.floor(sampleRate / 480 / step) * step;
  const lastLag = Math.ceil(sampleRate / 68 / step) * step;
  const count = wave.length - lastLag;
  let energy = 0;
  for (let i = 0; i < count; i += step) energy += wave[i] * wave[i];
  let beforePrevious = Infinity;
  let previous = 0;
  for (let lag = firstLag; lag <= lastLag; lag += step) {
    let product = 0;
    let shiftedEnergy = 0;
    for (let i = 0; i < count; i += step) {
      const shifted = wave[i + lag];
      product += wave[i] * shifted;
      shiftedEnergy += shifted * shifted;
    }
    const correlation = energy && shiftedEnergy ? product / Math.sqrt(energy * shiftedEnergy) : 0;
    if (previous > 0.62 && previous > beforePrevious && previous >= correlation) return true;
    beforePrevious = previous;
    previous = correlation;
  }
  return false;
}

async function listMicrophones() {
  if (!media?.enumerateDevices) return;
  try {
    const devices = (await media.enumerateDevices()).filter((device) => device.kind === "audioinput");
    const selected = deviceSelect.value;
    deviceSelect.replaceChildren(new Option("Системный микрофон", ""));
    devices.filter((device) => device.deviceId && device.deviceId !== "default")
      .forEach((device, index) => {
        deviceSelect.add(new Option(device.label || `Микрофон ${index + 1}`, device.deviceId));
      });
    if (Array.from(deviceSelect.options).some((option) => option.value === selected)) {
      deviceSelect.value = selected;
    }
  } catch {
    // Системный микрофон остаётся доступен без перечисления устройств.
  }
}

function stopPreview() {
  cancelAnimationFrame(previewFrame);
  previewFrame = undefined;
  avatar.setMouthOpen(0);
}

preview.addEventListener("click", () => {
  if (stream || button.disabled) return;
  stopPreview();
  status.textContent = "Проверка движения рта без микрофона.";
  const started = performance.now();
  function animate(now) {
    const elapsed = now - started;
    if (elapsed >= 1800) {
      stopPreview();
      status.textContent = "Проверка завершена. Включите микрофон и проверьте индикатор.";
      return;
    }
    avatar.setViseme("A");
    avatar.setMouthOpen(Math.max(0, Math.sin(elapsed / 95)));
    previewFrame = requestAnimationFrame(animate);
  }
  previewFrame = requestAnimationFrame(animate);
});

function stop() {
  generation++;
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach((track) => track.stop());
  context?.close().catch(() => {});
  stream = context = null;
  stopPreview();
  level.value = 0;
  speechState.hidden = true;
  button.textContent = "Включить микрофон";
  button.disabled = false;
  deviceSelect.disabled = preview.disabled = false;
  status.textContent = "Микрофон выключен";
}

function missingInput(error) {
  return ["NotFoundError", "DevicesNotFoundError", "OverconstrainedError"].includes(error.name)
    || /object can not be found here/i.test(error.message || "");
}

async function openMicrophone(selected) {
  const processing = { echoCancellation: true, noiseSuppression: true, autoGainControl: false };
  try {
    const audio = selected ? { ...processing, deviceId: { exact: selected } } : processing;
    return await media.getUserMedia({ audio, video: false });
  } catch (error) {
    if (!selected || !missingInput(error)) throw error;
    const fallback = await media.getUserMedia({ audio: processing, video: false });
    deviceSelect.value = "";
    return fallback;
  }
}

button.addEventListener("click", async () => {
  if (stream) return stop();
  stopPreview();
  const request = ++generation;
  button.disabled = deviceSelect.disabled = preview.disabled = true;
  status.textContent = "Ожидаю разрешение на доступ к микрофону…";
  try {
    if (!media?.getUserMedia) {
      throw new Error("Откройте страницу через localhost или HTTPS.");
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Браузер не поддерживает анализ звука.");
    // Возобновляем контекст в обработчике клика, пока браузер разрешает запуск звука.
    context = new AudioContextClass();
    // Safari и Chrome могут требовать запуск контекста прямо из клика.
    const resumeOnClick = context.resume().catch(() => {});
    const captured = await openMicrophone(deviceSelect.value);
    if (request !== generation) {
      captured.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = captured;
    const activeContext = context;
    if (activeContext.state !== "running") {
      status.textContent = "Микрофон разрешён. Запускаю анализ звука…";
      let timeout;
      try {
        await Promise.race([
          resumeOnClick.then(() => activeContext.resume()),
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Браузер не запустил обработку звука. Нажмите «Включить микрофон» ещё раз.")), 2500);
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    }
    if (request !== generation) return;
    const [track] = captured.getAudioTracks();
    if (!track || track.readyState === "ended") throw new Error("Микрофон отключился при запуске.");
    const analyser = activeContext.createAnalyser();
    analyser.fftSize = 2048;
    const source = activeContext.createMediaStreamSource(stream);
    const highpass = activeContext.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 95;
    const lowpass = activeContext.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 5400;
    const silentOutput = activeContext.createGain();
    silentOutput.gain.value = 0;
    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(analyser);
    analyser.connect(silentOutput);
    silentOutput.connect(activeContext.destination);
    const wave = new Float32Array(analyser.fftSize);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    let heardSignal = false;
    let lastSignal = performance.now();
    let voiceSince = null;
    let lastVoice = -Infinity;
    let lastOpening = 0;
    let speaking = false;
    const onsetMs = 55;
    const releaseMs = 105;
    speechState.textContent = "Пауза";
    speechState.hidden = false;
    function animate() {
      const now = performance.now();
      analyser.getFloatTimeDomainData(wave);
      let energy = 0;
      for (const sample of wave) energy += sample * sample;
      const rms = Math.sqrt(energy / wave.length);
      level.value = Math.min(1, rms * 8);
      const gain = Number(sensitivity.value);
      const threshold = 0.014 / Math.sqrt(gain);
      const voiced = rms >= threshold && hasVoicePeriod(wave, activeContext.sampleRate);
      if (voiced) {
        voiceSince ??= now;
        if (now - voiceSince >= onsetMs || now - lastVoice < releaseMs) {
          lastVoice = now;
          lastOpening = Math.min(1, (rms - threshold * 0.35) * gain * 15);
          analyser.getFloatFrequencyData(spectrum);
          avatar.setViseme(classifier.update(spectrum, activeContext.sampleRate));
        }
      } else {
        voiceSince = null;
      }
      // В паузах между гласными рот плавно закрывается. Шум не увеличивает раскрытие.
      const fade = Math.max(0, 1 - (now - lastVoice) / releaseMs);
      avatar.setMouthOpen(lastOpening * fade);
      if (speaking !== (fade > 0)) {
        speaking = fade > 0;
        speechState.textContent = speaking ? "Речь" : "Пауза";
      }
      if (rms > 0.0025) {
        lastSignal = now;
        if (!heardSignal) status.textContent = `Микрофон включён. ${track.label || ""}`;
        heardSignal = true;
      } else if (now - lastSignal > 4000) {
        heardSignal = false;
        status.textContent = track.muted
          ? "Микрофон временно заглушён. Проверьте устройство."
          : "Сигнал почти нулевой. Скажите что-нибудь или проверьте вход в настройках звука macOS.";
      }
      frame = requestAnimationFrame(animate);
    }
    track.addEventListener("ended", () => {
      if (request !== generation) return;
      stop();
      status.textContent = "Микрофон отключился. Выберите устройство и включите его снова.";
    });
    listMicrophones();
    status.textContent = `Микрофон включён. Скажите несколько слов. ${track.label || ""}`;
    animate();
    button.textContent = "Выключить микрофон";
    button.disabled = false;

  } catch (error) {
    if (request !== generation) return;
    stop();
    const messages = {
      NotAllowedError: "Разрешите микрофон в браузере и в настройках конфиденциальности macOS.",
      NotFoundError: "Микрофон не найден. Подключите его и повторите попытку.",
      OverconstrainedError: "Выбранный микрофон недоступен. Попробуйте системный микрофон.",
      NotReadableError: "Не удалось открыть микрофон. Проверьте устройство и попробуйте снова.",
    };
    status.textContent = missingInput(error)
      ? "Браузер не нашёл доступный микрофон. В macOS откройте «Звук → Вход», выберите встроенный микрофон и проверьте, движется ли уровень."
      : (messages[error.name] || error.message);
  }
});

present.addEventListener("click", async () => {
  try {
    if (!stage.requestFullscreen) throw new Error("Полноэкранный режим недоступен");
    await stage.requestFullscreen();
  } catch {
    status.textContent = "Полноэкранный режим недоступен. Можно показать вкладку целиком.";
  }
});
leaveFullscreen.addEventListener("click", async () => {
  if (document.fullscreenElement === stage) await document.exitFullscreen();
});
document.addEventListener("fullscreenchange", () => {
  const active = document.fullscreenElement === stage;
  if (active) {
    leaveFullscreen.hidden = false;
    leaveFullscreen.focus();
  } else if (!leaveFullscreen.hidden) {
    leaveFullscreen.hidden = true;
    present.focus();
  }
});
window.addEventListener("pagehide", stop);
button.disabled = preview.disabled = false;
present.disabled = !stage.requestFullscreen || !document.exitFullscreen;
status.textContent = "Микрофон выключен";

listMicrophones();
media?.addEventListener?.("devicechange", listMicrophones);
