import { PresenterTracker } from "./face-tracking.js?v=camera-7";

const TASKS_VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32";
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const FRAME_INTERVAL_MS = 90;

async function loadDetectors() {
  const { FaceLandmarker, FilesetResolver } = await import(`${TASKS_VISION}/vision_bundle.mjs`);
  const vision = await FilesetResolver.forVisionTasks(`${TASKS_VISION}/wasm`);
  const tracker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: FACE_MODEL },
    runningMode: "VIDEO",
    numFaces: 4,
    outputFaceBlendshapes: false,
  });
  try {
    const expression = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL },
      runningMode: "IMAGE",
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    return {
      tracker,
      expression,
      close() {
        tracker.close();
        expression.close();
      },
    };
  } catch (error) {
    tracker.close();
    throw error;
  }
}

function presenterBlendshapes(detector, frame, crop, context, points) {
  const { width, height } = frame;
  const outline = [10, 152, 234, 454].map((index) => points[index]);
  const left = Math.min(...outline.map((point) => point.x)) * width;
  const right = Math.max(...outline.map((point) => point.x)) * width;
  const top = Math.min(...outline.map((point) => point.y)) * height;
  const bottom = Math.max(...outline.map((point) => point.y)) * height;
  const size = Math.min(width, height, Math.max(right - left, bottom - top) * 1.35);
  if (!Number.isFinite(size) || size < 1) return [];
  const x = Math.max(0, Math.min(width - size, (left + right - size) / 2));
  const y = Math.max(0, Math.min(height - size, (top + bottom - size) / 2));
  context.drawImage(frame, x, y, size, size, 0, 0, crop.width, crop.height);

  const { faceLandmarks, faceBlendshapes } = detector.detect(crop);
  const [detected] = faceLandmarks;
  if (!detected || !faceBlendshapes?.length) return [];
  const leftEye = points[33];
  const rightEye = points[263];
  const eyeSpan = Math.hypot(
    (rightEye.x - leftEye.x) * width,
    (rightEye.y - leftEye.y) * height,
    ((rightEye.z ?? 0) - (leftEye.z ?? 0)) * width
  );
  const matches = [33, 263, 1].every((index) => {
    const dx = x + detected[index].x * size - points[index].x * width;
    const dy = y + detected[index].y * size - points[index].y * height;
    return Math.hypot(dx, dy) < eyeSpan * 0.26;
  });
  return matches ? faceBlendshapes[0].categories : [];
}

const STATE_MESSAGES = {
  idle: "Сядьте перед камерой и нажмите «Зафиксировать ведущего».",
  calibrating: "Смотрите прямо в камеру. Для настройки расслабьте лицо на секунду.",
  recovering: "Мимика на паузе. Повернитесь к камере, чтобы продолжить.",
  lost: "Вернитесь в кадр и снова нажмите «Зафиксировать ведущего».",
};
const EMOTION_LABELS = {
  no_emotion: "нейтрально",
  joy: "радость",
  surprise: "удивление",
  anger: "злость",
  sadness: "грусть",
};
const EXAMPLE_MESSAGES = {
  saved: "Пример сохранён для текущего ведущего.",
  weak: "Выражение не удалось запомнить. Покажите его чуть сильнее и удерживайте до конца записи.",
  similar: "Выражение получилось слишком похоже на другой сохранённый пример. Попробуйте ещё раз.",
};

export function setupLiveCamera(avatar) {
  const toggle = document.querySelector("#camera");
  const lock = document.querySelector("#lockPresenter");
  const status = document.querySelector("#cameraStatus");
  const choice = document.querySelector("#calibrationChoice");
  const keepCalibration = document.querySelector("#keepCalibration");
  const resetCalibration = document.querySelector("#resetCalibration");
  const exampleEmotion = document.querySelector("#exampleEmotion");
  const remember = document.querySelector("#rememberExpression");
  const exampleStatus = document.querySelector("#exampleStatus");
  // The video is an input to the detector and never added to either document.
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const frame = document.createElement("canvas");
  const crop = document.createElement("canvas");
  crop.width = crop.height = 256;
  const frameContext = frame.getContext("2d");
  const cropContext = crop.getContext("2d");
  let session = null;

  function setEmotion(emotion) {
    if (avatar.emotion !== emotion) avatar.setEmotion(emotion);
  }

  function showExampleStatus(tracker) {
    const sample = tracker?.exampleSample;
    const result = tracker?.exampleResult;
    const ready = tracker?.state === "tracking";
    remember.disabled = !ready || Boolean(sample);
    exampleEmotion.disabled = remember.disabled;
    let message = ready
      ? "Выберите выражение, покажите его и удерживайте, пока студия запоминает пример."
      : "Сначала зафиксируйте ведущего.";
    if (tracker?.examples.size && !ready) message = "Сохранённые примеры ждут возвращения ведущего.";
    if (sample) message = `Удерживайте выражение «${EMOTION_LABELS[sample.emotion]}».`;
    if (result) message = EXAMPLE_MESSAGES[result.outcome];
    if (message !== exampleStatus.textContent) exampleStatus.textContent = message;
  }

  function showTrackingStatus(active) {
    const { tracker } = active;
    const { state, emotion } = tracker;
    const showChoice = tracker.examples.size > 0 && (state === "lost" || active.choosingCalibration);
    choice.hidden = !showChoice;
    lock.disabled = false;
    let message = state === "tracking"
      ? `Ведущий зафиксирован. Мимика — ${EMOTION_LABELS[emotion]}.`
      : STATE_MESSAGES[state];
    if (state === "lost" && showChoice) {
      message = "Камера потеряла ведущего. Настройки мимики сохранены.";
    } else if (state === "calibrating" && tracker.examples.size && !tracker.previous) {
      message = "Настройки сохранены. Сядьте по центру кадра и посмотрите прямо в камеру.";
    }
    if (status.textContent !== message) status.textContent = message;
    showExampleStatus(tracker);
  }

  function startTracking(active, resetExamples = false) {
    active.choosingCalibration = false;
    active.tracker.arm({ resetExamples });
    showTrackingStatus(active);
    setEmotion("no_emotion");
  }

  function stop(message = "Камера выключена.") {
    const active = session;
    session = null;
    if (active) {
      clearTimeout(active.timer);
      active.capture?.getTracks().forEach((track) => track.stop());
      active.detectors?.close();
    }
    video.pause();
    video.srcObject = null;
    frameContext?.clearRect(0, 0, frame.width, frame.height);
    cropContext?.clearRect(0, 0, crop.width, crop.height);
    setEmotion("no_emotion");
    lock.disabled = true;
    choice.hidden = true;
    showExampleStatus();
    toggle.textContent = "Включить камеру для мимики";
    status.textContent = message;
  }

  function update(active) {
    if (session !== active) return;
    const now = performance.now();
    try {
      active.tracker.checkFrameGap(now);
      const needsFrame = ["calibrating", "tracking", "recovering"].includes(active.tracker.state);
      if (needsFrame && video.readyState >= 2 && video.videoHeight && video.currentTime !== active.videoTime) {
        active.videoTime = video.currentTime;
        if (frame.width !== video.videoWidth) frame.width = video.videoWidth;
        if (frame.height !== video.videoHeight) frame.height = video.videoHeight;
        frameContext.drawImage(video, 0, 0);
        const { tracker, expression } = active.detectors;
        const { faceLandmarks } = tracker.detectForVideo(frame, now);
        active.tracker.update(faceLandmarks, frame.width / frame.height, now,
          (points) => presenterBlendshapes(expression, frame, crop, cropContext, points)
        );
      }
      showTrackingStatus(active);
      setEmotion(active.tracker.emotion);
    } catch (error) {
      console.error("Face tracking failed", error);
      stop("Не удалось продолжить обработку камеры. Включите её ещё раз.");
      return;
    }
    const delay = Math.max(25, FRAME_INTERVAL_MS - (performance.now() - now));
    active.timer = setTimeout(() => update(active), delay);
  }

  toggle.addEventListener("click", async () => {
    if (session) return stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      status.textContent = "Камера доступна при открытии студии через localhost или HTTPS.";
      return;
    }
    if (!frameContext || !cropContext) {
      status.textContent = "Браузер не поддерживает обработку кадров камеры.";
      return;
    }
    const active = { tracker: new PresenterTracker() };
    session = active;
    toggle.textContent = "Выключить камеру";
    status.textContent = "Ожидаю разрешение на доступ к камере…";
    try {
      const capture = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (session !== active) {
        capture.getTracks().forEach((track) => track.stop());
        return;
      }
      active.capture = capture;
      const [track] = capture.getVideoTracks();
      if (!track || track.readyState === "ended") throw new Error("Camera track ended");
      track.addEventListener("ended", () => {
        if (session === active) stop("Камера отключилась. Включите её ещё раз.");
      });
      video.srcObject = capture;
      await video.play();
      if (session !== active) return;
      status.textContent = "Загружаю модель мимики…";
      const detectors = await loadDetectors();
      if (session !== active) {
        detectors.close();
        return;
      }
      active.detectors = detectors;
      update(active);
    } catch (error) {
      if (session !== active) return;
      console.error("Camera setup failed", error);
      const messages = {
        NotAllowedError: "Разрешите камеру в браузере и настройках системы.",
        NotFoundError: "Камера не найдена. Подключите устройство и попробуйте ещё раз.",
        NotReadableError: "Камера недоступна. Закройте приложения, которые её используют, и попробуйте ещё раз.",
      };
      stop(messages[error.name] || (active.capture
        ? "Не удалось запустить обработку камеры. Проверьте подключение к интернету и попробуйте в Chrome."
        : "Не удалось включить камеру. Проверьте её разрешения и подключение."));
    }
  });

  lock.addEventListener("click", () => {
    const active = session;
    if (!active?.detectors) return;
    if (active.tracker.examples.size && choice.hidden) {
      active.choosingCalibration = true;
      showTrackingStatus(active);
      keepCalibration.focus();
    } else {
      startTracking(active);
    }
  });
  keepCalibration.addEventListener("click", () => {
    if (session?.detectors && !choice.hidden) startTracking(session);
  });
  resetCalibration.addEventListener("click", () => {
    if (session?.detectors && !choice.hidden) startTracking(session, true);
  });
  remember.addEventListener("click", () => {
    const tracker = session?.tracker;
    if (tracker?.startExample(exampleEmotion.value, performance.now())) showExampleStatus(tracker);
  });
  window.addEventListener("pagehide", () => stop());
  toggle.disabled = false;
}
