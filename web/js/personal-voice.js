import { accountRequest, setupAccount } from "./account.js?v=2";

const SAMPLE_RATE = 24000;
const MAX_SECONDS = 12;

async function toWav(blob) {
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  const length = Math.min(buffer.length, SAMPLE_RATE * MAX_SECONDS);
  if (length < SAMPLE_RATE * 3) throw new Error("Запишите хотя бы три секунды речи.");
  const output = new ArrayBuffer(44 + length * 2);
  const view = new DataView(output);
  function label(offset, value) {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  }
  label(0, "RIFF");
  view.setUint32(4, output.byteLength - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, length * 2, true);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < length; i++) {
    const sample = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return new Blob([output], { type: "audio/wav" });
}

function encode(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result.split(",")[1]));
    reader.addEventListener("error", () => reject(new Error("Не удалось прочитать запись.")));
    reader.readAsDataURL(blob);
  });
}

export function setupPersonalVoice(onChange) {
  const form = document.querySelector("#personalVoiceForm");
  const record = document.querySelector("#recordVoice");
  const save = document.querySelector("#saveVoice");
  const transcript = document.querySelector("#voiceTranscript");
  const listen = document.querySelector("#recordingPreview");
  const status = document.querySelector("#recordingStatus");
  const badge = document.querySelector("#personalVoiceStatus");
  let recorder, stream, timer, wav, previewUrl, account;
  let generation = 0;

  function release() {
    clearTimeout(timer);
    generation++;
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
    stream = recorder = null;
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    wav = previewUrl = null;
    listen.removeAttribute("src");
    listen.hidden = save.disabled = true;
  }

  setupAccount(document.querySelector("#accountPanel"), (user) => {
    release();
    clearPreview();
    account = user;
    record.disabled = !user.username;
    record.textContent = "Начать запись";
    badge.hidden = !user.has_voice;
    status.textContent = user.has_voice ? "Голос готов. Новая запись заменит его после сохранения."
      : user.username ? "Запишите от 3 до 12 секунд речи." : "Чтобы сохранить запись, войдите через кнопку в шапке.";
    onChange(user.has_voice);
  });

  record.addEventListener("click", async () => {
    if (recorder?.state === "recording") { recorder.stop(); return; }
    if (!account?.username) return;
    clearPreview();
    const current = ++generation;
    record.disabled = true;
    try {
      const captured = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current !== generation) {
        captured.getTracks().forEach(track => track.stop());
        return;
      }
      stream = captured;
      recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.addEventListener("dataavailable", event => chunks.push(event.data));
      recorder.addEventListener("stop", async () => {
        captured.getTracks().forEach(track => track.stop());
        if (current !== generation) return;
        release();
        const decoding = generation;
        record.textContent = "Начать запись";
        record.disabled = true;
        try {
          const output = await toWav(new Blob(chunks, { type: chunks[0]?.type }));
          if (decoding !== generation) return;
          wav = output;
          previewUrl = URL.createObjectURL(wav);
          listen.src = previewUrl;
          listen.hidden = save.disabled = false;
          status.textContent = "Прослушайте запись и проверьте, что текст совпадает.";
        } catch (error) {
          if (decoding === generation) status.textContent = error.message;
        } finally {
          if (decoding === generation) record.disabled = false;
        }
      });
      recorder.start();
      record.textContent = "Остановить запись";
      status.textContent = "Идёт запись. Прочитайте фразу обычным голосом.";
      record.disabled = false;
      timer = setTimeout(() => recorder?.state === "recording" && recorder.stop(), MAX_SECONDS * 1000);
    } catch {
      release();
      record.disabled = !account?.username;
      status.textContent = "Не удалось записать звук. Проверьте разрешение на микрофон.";
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!wav || !account?.username) return;
    const owner = account;
    save.disabled = record.disabled = true;
    try {
      const audio = await encode(wav);
      if (account !== owner) return;
      await accountRequest("/voice", "PUT", { audio, transcript: transcript.value });
      if (account !== owner) return;
      account.has_voice = true;
      badge.hidden = false;
      status.textContent = "Голос сохранён и выбран для озвучки.";
      onChange(true, true);
    } catch (error) {
      if (account === owner) status.textContent = error.message;
    } finally {
      if (account === owner) save.disabled = record.disabled = false;
    }
  });
  window.addEventListener("pagehide", release);
}
