const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { createContext, runInContext } = require("node:vm");

const source = (name) => readFileSync(join(__dirname, "../web/js", name), "utf8")
  .replace(/^import .*\n/gm, "").replace(/^export /gm, "");
const trackerSource = source("face-tracking.js");
const PresenterTracker = runInContext(trackerSource + "\nPresenterTracker;", createContext());

function face({ x = 0.5, width = 0.18, mood = "neutral", noseHeight = 0.32, yaw = 0 } = {}) {
  const points = [];
  points.mood = mood;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  function point(index, horizontal, vertical, depth = 0) {
    points[index] = {
      x: x + (horizontal * cos + depth * sin) * width,
      y: 0.43 + vertical * width,
      z: (depth * cos - horizontal * sin) * width,
    };
  }
  point(33, -0.5, 0);
  point(263, 0.5, 0);
  point(1, 0, noseHeight, -0.37);
  point(168, 0, -0.08);
  point(133, -0.17, 0.01);
  point(362, 0.17, 0.01);
  point(129, -0.23, 0.27);
  point(358, 0.23, 0.27);
  point(10, 0, -0.55);
  point(152, 0, 0.78);
  point(234, -0.62, 0.30);
  point(454, 0.62, 0.30);
  const smile = mood === "smile";
  const eyebrowsUp = mood === "surprise" || mood === "mixedSurprise";
  const furrow = mood === "geometricAnger";
  const mouthCorner = {
    smile: 0.44, sadness: 0.56, mixedSurprise: 0.56, subtleSadness: 0.52,
  }[mood] ?? 0.51;
  point(61, smile ? -0.43 : -0.30, mouthCorner);
  point(291, smile ? 0.43 : 0.30, mouthCorner);
  point(13, 0, 0.50);
  point(14, 0, ["talking", "mixedSurprise"].includes(mood) ? 0.64 : 0.53);
  point(105, -0.33, eyebrowsUp ? -0.30 : -0.18);
  point(334, 0.33, eyebrowsUp ? -0.30 : -0.18);
  point(107, furrow ? -0.09 : -0.13, furrow ? -0.14 : -0.18);
  point(336, furrow ? 0.09 : 0.13, furrow ? -0.14 : -0.18);
  point(145, -0.33, 0.04);
  point(374, 0.33, 0.04);
  const upperLid = eyebrowsUp ? -0.12 : mood === "blink" ? 0.038 : -0.03;
  point(159, -0.33, upperLid);
  point(386, 0.33, upperLid);
  return points;
}

function blendshapes(points) {
  const scores = {};
  function pair(name, value) {
    scores[name + "Left"] = scores[name + "Right"] = value;
  }
  switch (points.mood) {
    case "smile":
      pair("mouthSmile", 0.42);
      break;
    case "talking":
      pair("mouthSmile", 0.30);
      scores.jawOpen = 0.75;
      break;
    case "surprise":
      pair("browOuterUp", 0.35);
      pair("eyeWide", 0.45);
      break;
    case "mixedSurprise":
      scores.browInnerUp = 0.37;
      pair("browOuterUp", 0.06);
      pair("eyeWide", 0.085);
      pair("mouthFrown", 0.25);
      scores.jawOpen = 0.30;
      break;
    case "anger":
      pair("browDown", 0.35);
      pair("eyeSquint", 0.21);
      pair("mouthSmile", 0.24);
      break;
    case "mildAnger":
      pair("browDown", 0.14);
      pair("eyeSquint", 0.075);
      break;
    case "sadness":
      scores.browInnerUp = 0.31;
      pair("browOuterUp", 0.07);
      pair("mouthFrown", 0.08);
      break;
    case "subtleSadness":
      scores.browInnerUp = 0.09;
      pair("mouthFrown", 0.16);
      break;
    case "speakingSadness":
      scores.browInnerUp = 0.14;
      pair("mouthFrown", 0.22);
      scores.jawOpen = 0.24;
      break;
    default:
      pair("mouthSmile", 0.04);
  }
  return Object.entries(scores).map(([categoryName, score]) => ({ categoryName, score }));
}

function frame(tracker, faces, time, scores = blendshapes) {
  return tracker.update(faces, 4 / 3, time, scores);
}

function armAndCalibrate(tracker, options) {
  tracker.arm();
  for (let time = 0; time <= 630; time += 90) frame(tracker, [face(options)], time);
  assert.equal(tracker.state, "tracking");
}

test("the presenter stays selected when a bystander changes position and detector order", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  const bystander = face({ x: 0.83, width: 0.10, mood: "surprise" });
  const presenterOnly = (points) => {
    assert.notEqual(points, bystander);
    return blendshapes(points);
  };
  frame(tracker, [bystander, face({ mood: "talking" })], 720, presenterOnly);
  frame(tracker, [face({ mood: "talking" }), bystander], 810, presenterOnly);
  frame(tracker, [bystander, face({ mood: "talking" })], 900, presenterOnly);
  assert.equal(tracker.state, "tracking");
  assert.equal(tracker.emotion, "no_emotion");
  for (let time = 990; time <= 1170; time += 90) {
    frame(tracker, [bystander, face({ x: 0.49, mood: "smile" })], time, presenterOnly);
  }
  assert.equal(tracker.emotion, "joy");
  for (let time = 1260; time <= 1440; time += 90) {
    frame(tracker, [face({ x: 0.49, mood: "surprise" }), bystander], time, presenterOnly);
  }
  assert.equal(tracker.emotion, "surprise");
});

test("a sustained scowl or sadness changes the expression while a brief movement does not", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  frame(tracker, [face({ mood: "anger" })], 720);
  frame(tracker, [face()], 810);
  assert.equal(tracker.emotion, "no_emotion");
  for (let time = 900; time <= 1080; time += 90) frame(tracker, [face({ mood: "anger" })], time);
  assert.equal(tracker.emotion, "anger");
  for (let time = 1170; time <= 1350; time += 90) frame(tracker, [face({ mood: "sadness" })], time);
  assert.equal(tracker.emotion, "sadness");
  for (let time = 1440; time <= 1710; time += 90) frame(tracker, [face({ mood: "talking" })], time);
  assert.equal(tracker.emotion, "no_emotion");
});

test("raised brows and wide eyes keep an open-mouth surprise from becoming sadness", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  for (let time = 720; time <= 900; time += 90) frame(tracker, [face({ mood: "mixedSurprise" })], time);
  assert.equal(tracker.emotion, "surprise");
  for (let time = 990; time <= 1170; time += 90) frame(tracker, [face({ mood: "sadness" })], time);
  assert.equal(tracker.emotion, "sadness");
});

test("the avatar reacts to a mild scowl and keeps a sad expression during speech", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  for (let time = 720; time <= 900; time += 90) frame(tracker, [face({ mood: "mildAnger" })], time);
  assert.equal(tracker.emotion, "anger");
  for (let time = 990; time <= 1170; time += 90) frame(tracker, [face({ mood: "speakingSadness" })], time);
  assert.equal(tracker.emotion, "sadness");
});

test("a geometric brow furrow works without blendshapes while blinking and talking stay neutral", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  for (let time = 720; time <= 900; time += 90) frame(tracker, [face({ mood: "geometricAnger" })], time, () => []);
  assert.equal(tracker.emotion, "anger");
  for (let time = 990; time <= 1260; time += 90) frame(tracker, [face({ mood: "blink" })], time);
  assert.equal(tracker.emotion, "no_emotion");
  for (let time = 1350; time <= 1530; time += 90) frame(tracker, [face({ mood: "talking" })], time);
  assert.equal(tracker.emotion, "no_emotion");
});

test("a personal example recognizes a subtle expression and rejects weak or duplicate poses", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  let time = 720;
  function show(mood, frames) {
    for (let index = 0; index < frames; index++, time += 90) frame(tracker, [face({ mood })], time);
  }
  show("subtleSadness", 4);
  assert.equal(tracker.emotion, "no_emotion");
  assert.equal(tracker.startExample("sadness", time), true);
  assert.equal(tracker.startExample("anger", time), false);
  show("subtleSadness", 18);
  assert.equal(tracker.exampleResult.outcome, "saved");
  assert.equal(tracker.emotion, "sadness");
  show("neutral", 4);
  assert.equal(tracker.emotion, "no_emotion");

  tracker.startExample("anger", time);
  show("neutral", 17);
  assert.equal(tracker.exampleResult.outcome, "weak");
  tracker.startExample("surprise", time);
  show("subtleSadness", 17);
  assert.equal(tracker.exampleResult.outcome, "similar");
  assert.deepEqual([...tracker.examples.keys()], ["sadness"]);

  tracker.startExample("surprise", time);
  show("mixedSurprise", 18);
  assert.equal(tracker.exampleResult.outcome, "saved");
  assert.equal(tracker.emotion, "surprise");
  show("subtleSadness", 4);
  assert.equal(tracker.emotion, "sadness");

  tracker.startExample("joy", time);
  frame(tracker, [], time);
  assert.equal(tracker.state, "recovering");
  assert.equal(tracker.exampleSample, null);
  assert.equal(tracker.examples.size, 2);
  tracker.checkFrameGap(time + 1600);
  assert.equal(tracker.state, "lost");
  armAndCalibrate(tracker);
  assert.equal(tracker.examples.size, 2);
  armAndCalibrate(tracker, { noseHeight: 0.50 });
  assert.equal(tracker.examples.size, 2);
  const replacement = face({ noseHeight: 0.72 });
  tracker.arm();
  for (let time = 0; time <= 900; time += 90) {
    frame(tracker, [replacement], time, () => assert.fail("Unmatched presenter reached the expression detector"));
  }
  assert.equal(tracker.state, "calibrating");
  assert.equal(tracker.examples.size, 2);
  tracker.arm({ resetExamples: true });
  assert.equal(tracker.examples.size, 0);
  for (let time = 0; time <= 630; time += 90) frame(tracker, [replacement], time);
  assert.equal(tracker.state, "tracking");
});

test("head turns preserve the lock and a short missing or distorted frame recovers", () => {
  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  const checkSelected = (expected, time) => {
    const presenter = face({ ...expected, mood: "smile" });
    frame(tracker, [presenter], time, (points) => {
      assert.equal(points, presenter);
      return blendshapes(points);
    });
    assert.equal(tracker.state, "tracking");
  };
  checkSelected({ yaw: 0.28, x: 0.53 }, 720);
  checkSelected({ yaw: 0.49, x: 0.55 }, 810);
  checkSelected({ yaw: 0.65, x: 0.56 }, 900);
  assert.equal(tracker.emotion, "joy");
  const unexpected = () => assert.fail("Unconfirmed frame sent to expression detector");
  frame(tracker, [], 990, unexpected);
  assert.equal(tracker.state, "recovering");
  assert.equal(tracker.emotion, "no_emotion");
  frame(tracker, [face({ yaw: 0.66, x: 0.56, noseHeight: 0.65 })], 1080, unexpected);
  assert.equal(tracker.state, "recovering");
  frame(tracker, [face({ yaw: 0.39, x: 0.55 })], 1170, unexpected);
  assert.equal(tracker.state, "recovering");
  frame(tracker, [face({ yaw: 0.19, x: 0.54 })], 1260, unexpected);
  assert.equal(tracker.state, "tracking");
  checkSelected({ yaw: -0.3, x: 0.51 }, 1350);
  checkSelected({ yaw: -0.43, x: 0.51 }, 1440);
  checkSelected({ yaw: -0.5, x: 0.50 }, 1530);
  assert.equal(tracker.emotion, "joy");
});

test("an overlapping person, disappearance, or replacement cannot acquire an existing lock", () => {
  const unexpected = () => assert.fail("Ambiguous face sent to expression detector");
  for (const { faces: ambiguous, expected } of [
    { faces: [face(), face({ x: 0.62, mood: "smile" })], expected: "lost" },
    { faces: [face({ x: 0.80, mood: "smile" })], expected: "lost" },
    { faces: [face({ noseHeight: 0.63, mood: "smile" })], expected: "recovering" },
  ]) {
    const tracker = new PresenterTracker();
    armAndCalibrate(tracker);
    frame(tracker, ambiguous, 720, unexpected);
    assert.equal(tracker.state, expected);
    for (let time = 810; time <= 2250; time += 90) frame(tracker, ambiguous, time, unexpected);
    assert.equal(tracker.state, "lost");
    assert.equal(tracker.emotion, "no_emotion");
    armAndCalibrate(tracker);
  }

  const tracker = new PresenterTracker();
  armAndCalibrate(tracker);
  const bystander = face({ x: 0.72, mood: "smile" });
  frame(tracker, [face(), bystander], 720);
  frame(tracker, [], 810, unexpected);
  frame(tracker, [face({ mood: "smile" })], 900, unexpected);
  assert.equal(tracker.state, "lost");
});

test("initial calibration requires one face and a frozen feed invalidates tracking", () => {
  const tracker = new PresenterTracker();
  tracker.arm();
  frame(tracker, [face(), face({ x: 0.8 })], 0);
  frame(tracker, [face({ x: 0.8 })], 90);
  assert.equal(tracker.state, "calibrating");
  frame(tracker, [face()], 180);
  assert.equal(frame(tracker, [face({ x: 0.8 })], 270), "lost");
  armAndCalibrate(tracker);
  tracker.checkFrameGap(1210);
  assert.equal(tracker.state, "recovering");
  tracker.checkFrameGap(2250);
  assert.equal(tracker.state, "lost");
});

test("the camera analyzes the matching presenter crop and releases both detectors", async () => {
  const makeControl = () => ({
    disabled: true,
    addEventListener(_name, listener) { this.click = listener; },
    focus() { this.focused = true; },
  });
  const ids = [
    "#camera", "#lockPresenter", "#cameraStatus", "#exampleEmotion", "#rememberExpression", "#exampleStatus",
    "#calibrationChoice", "#keepCalibration", "#resetCalibration",
  ];
  const controls = Object.fromEntries(ids.map(id => [id, makeControl()]));
  controls["#calibrationChoice"].hidden = true;
  const video = { currentTime: 0, videoWidth: 640, videoHeight: 480, readyState: 2, async play() {}, pause() {} };
  const state = { emotion: "no_emotion", setEmotion(emotion) { this.emotion = emotion; } };
  const options = [];
  let constraints, timer, detections = 0, stops = 0, closes = 0, time = 0, pagehide, cropArgs;
  let detectedFace = face();
  let activeFace = detectedFace;
  const track = { stop() { stops++; }, addEventListener() {} };
  const capture = { getTracks: () => [track], getVideoTracks: () => [track] };
  const context = createContext({
    PresenterTracker,
    document: {
      querySelector: id => controls[id],
      createElement(tag) {
        if (tag === "video") return video;
        assert.equal(tag, "canvas");
        return { getContext: () => ({
          drawImage(source, ...args) {
            if (source !== video) cropArgs = args;
          },
          clearRect() {},
        }) };
      },
    },
    navigator: { mediaDevices: { async getUserMedia(value) { constraints = value; return capture; } } },
    window: { addEventListener(_name, listener) { pagehide = listener; } },
    performance: { now: () => time },
    setTimeout(listener) { timer = listener; },
    clearTimeout() { timer = null; },
    async loadTasksVision() {
      return {
        FilesetResolver: { async forVisionTasks(url) { assert.match(url, /0\.10\.32\/wasm$/); } },
        FaceLandmarker: { async createFromOptions(_vision, value) {
          options.push(value);
          return {
            detectForVideo(frame) {
              assert.equal(value.outputFaceBlendshapes, false);
              assert.notEqual(frame, video);
              detections++;
              return { faceLandmarks: activeFace ? [activeFace] : [] };
            },
            detect(crop) {
              assert.equal(value.outputFaceBlendshapes, true);
              assert.equal(crop.width, 256);
              const [x, y, size] = cropArgs;
              return {
                faceLandmarks: [detectedFace.map((point) => ({
                  x: (point.x * video.videoWidth - x) / size,
                  y: (point.y * video.videoHeight - y) / size,
                }))],
                faceBlendshapes: [{ categories: blendshapes(detectedFace) }],
              };
            },
            close() { closes++; },
          };
        } },
      };
    },
  });
  const camera = source("live-camera.js").replace('import(`${TASKS_VISION}/vision_bundle.mjs`)', "loadTasksVision()");
  const setup = runInContext(camera + "\nsetupLiveCamera;", context);
  setup(state);
  assert.equal(constraints, undefined);
  await controls["#camera"].click();
  assert.equal(constraints.audio, false);
  assert.equal(options[0].outputFaceBlendshapes, false);
  assert.equal(options[0].numFaces, 4);
  assert.equal(options[1].outputFaceBlendshapes, true);
  assert.equal(options[1].numFaces, 1);
  assert.equal(detections, 0);
  assert.equal(controls["#lockPresenter"].disabled, false);
  assert.equal(controls["#rememberExpression"].disabled, true);
  controls["#lockPresenter"].click();
  for (time = 90; time <= 810; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.match(controls["#cameraStatus"].textContent, /Ведущий зафиксирован/);
  assert.equal(controls["#rememberExpression"].disabled, false);
  detectedFace = face({ x: 0.62, mood: "anger" });
  for (; time <= 1170; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.equal(state.emotion, "no_emotion");
  activeFace = detectedFace = face({ mood: "anger" });
  for (; time <= 1530; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.equal(state.emotion, "anger");
  assert.match(controls["#cameraStatus"].textContent, /злость/);
  controls["#exampleEmotion"].value = "anger";
  controls["#rememberExpression"].click();
  assert.equal(controls["#rememberExpression"].disabled, true);
  assert.match(controls["#exampleStatus"].textContent, /Удерживайте/);
  for (const until = time + 1530; time <= until; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.match(controls["#exampleStatus"].textContent, /Пример сохранён/);
  controls["#lockPresenter"].click();
  assert.equal(controls["#calibrationChoice"].hidden, false);
  assert.equal(controls["#keepCalibration"].focused, true);
  controls["#keepCalibration"].click();
  activeFace = detectedFace = face();
  for (const until = time + 900; time <= until; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.equal(controls["#calibrationChoice"].hidden, true);
  activeFace = null;
  video.currentTime = time / 1000;
  timer();
  assert.match(controls["#cameraStatus"].textContent, /Мимика на паузе/);
  assert.match(controls["#exampleStatus"].textContent, /Сохранённые примеры/);
  assert.equal(controls["#rememberExpression"].disabled, true);
  assert.equal(controls["#calibrationChoice"].hidden, true);
  activeFace = detectedFace = face({ yaw: 0.45, mood: "anger" });
  for (const until = time + 540; time <= until; time += 90) {
    video.currentTime = time / 1000;
    timer();
  }
  assert.match(controls["#cameraStatus"].textContent, /Ведущий зафиксирован/);
  assert.equal(controls["#rememberExpression"].disabled, false);
  assert.equal(state.emotion, "anger");

  function showFace(face, duration) {
    activeFace = detectedFace = face;
    for (const until = time + duration; time < until; time += 90) {
      video.currentTime = time / 1000;
      timer();
    }
  }
  showFace(null, 1800);
  assert.equal(controls["#calibrationChoice"].hidden, false);
  assert.match(controls["#cameraStatus"].textContent, /Настройки мимики сохранены/);
  assert.equal(controls["#lockPresenter"].disabled, false);
  controls["#lockPresenter"].click();
  assert.equal(controls["#calibrationChoice"].hidden, true);
  showFace(face(), 850);
  assert.match(controls["#cameraStatus"].textContent, /Ведущий зафиксирован/);
  showFace(null, 1800);
  assert.equal(controls["#calibrationChoice"].hidden, false);
  controls["#resetCalibration"].click();
  assert.equal(controls["#calibrationChoice"].hidden, true);
  showFace(face({ noseHeight: 0.72 }), 850);
  assert.match(controls["#cameraStatus"].textContent, /Ведущий зафиксирован/);
  showFace(null, 1800);
  assert.equal(controls["#calibrationChoice"].hidden, true);
  pagehide();
  assert.equal(video.srcObject, null);
  assert.equal(stops, 1);
  assert.equal(closes, 2);
  assert.equal(timer, null);
});

test("the OBS window receives only animation from its studio and resets when it disconnects", () => {
  const origin = "http://127.0.0.1:8000";
  const output = { focus() {}, postMessage(data, target) {
    assert.equal(target, origin);
    this.data = data;
  } };
  const openButton = { addEventListener(_name, listener) { this.click = listener; } };
  const studio = { character: "haru", emotion: "joy", viseme: "O", amp: 0.6 };
  let sendFrame;
  const connectOutput = runInContext(source("live-output.js") + "\nattachStreamWindow;", createContext({
    location: { origin },
    document: { querySelector: id => id === "#streamWindow" ? openButton : {} },
    window: { addEventListener() {}, open(path) {
      assert.equal(path, "/studio/output");
      return output;
    } },
    setInterval(listener) { sendFrame = listener; },
    clearInterval() {},
  }));
  connectOutput(studio);
  openButton.click();
  sendFrame();
  assert.deepEqual(Object.keys(output.data).sort(), ["character", "emotion", "mouth", "type", "viseme"]);

  const opener = {};
  const avatar = {
    emotion: "no_emotion",
    setEmotion(value) { this.emotion = value; },
    setCharacter(value) { this.character = value; },
    setViseme(value) { this.viseme = value; },
    setMouthOpen(value) { this.mouth = value; },
  };
  let receive, expire;
  const receiveState = runInContext(source("live-output.js") + "\nreceiveStreamState;", createContext({
    location: { origin },
    window: { opener, addEventListener(_name, listener) { receive = listener; } },
    setTimeout(listener) { expire = listener; },
    clearTimeout() {},
  }));
  receiveState(avatar);
  receive({ origin: "https://example.test", source: opener, data: output.data });
  receive({ origin, source: {}, data: output.data });
  assert.equal(avatar.emotion, "no_emotion");
  receive({ origin, source: opener, data: output.data });
  assert.equal(avatar.character, "haru");
  assert.equal(avatar.emotion, "joy");
  assert.equal(avatar.viseme, "O");
  assert.equal(avatar.mouth, 0.6);
  expire();
  assert.equal(avatar.emotion, "no_emotion");
  assert.equal(avatar.mouth, 0);
});
