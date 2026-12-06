const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const ids = ["#mic", "#status", "#micLevel", "#micGain", "#micDevice", "#present", "#previewMouth", "#liveStage", "#speechState", "#leaveFullscreen"];
const nodes = Object.fromEntries(ids.map(id => [id, {
  addEventListener(_event, handler) { this.handler = handler; },
  focus() { focused = id; },
}]));
let focused;
const pageEvents = {};
const document = {
  querySelector: id => nodes[id],
  addEventListener: (name, handler) => { pageEvents[name] = handler; },
  async exitFullscreen() {
    this.fullscreenElement = null;
    pageEvents.fullscreenchange();
  },
};
nodes["#leaveFullscreen"].hidden = true;
nodes["#liveStage"].requestFullscreen = async () => {
  document.fullscreenElement = nodes["#liveStage"];
  pageEvents.fullscreenchange();
};
nodes["#micGain"].value = 3;
nodes["#micDevice"].value = "test-microphone";
let constraints, readTime = 0;
let stopped = false, closed = false, denied = false, missingDevice = false;
let signal = () => 0;
let seed = 73;
function noise() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
}
const voice = i => 0.02 * Math.sin(2 * Math.PI * 185 * i / 48000)
  + 0.009 * Math.sin(2 * Math.PI * 370 * i / 48000);
const frames = new Map();
let frameId = 0;
function advance(time) {
  readTime = time;
  const current = [...frames.values()];
  frames.clear();
  for (const callback of current) callback(time);
}
const track = { stop() { stopped = true; }, addEventListener() {} };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };

class MockAudioContext {
  state = "running";
  sampleRate = 48000;
  resume() { return Promise.resolve(); }
  close() { closed = true; return Promise.resolve(); }
  createGain() { return { gain: { value: 1 }, connect() {} }; }
  createBiquadFilter() { return { frequency: { value: 0 }, connect() {} }; }
  createMediaStreamSource() { return { connect() {} }; }
  createAnalyser() {
    return {
      frequencyBinCount: 512,
      connect() {},
      getFloatTimeDomainData(data) { for (let i = 0; i < data.length; i += 1) data[i] = signal(i); },
      getFloatFrequencyData(data) { data.fill(-25); },
    };
  }
}

const context = vm.createContext({
  VisemeClassifier: class { update() { return "A"; } },
  setupLiveCamera() {},
  setupAccount() {},
  attachStreamWindow() {},
  document,
  navigator: { mediaDevices: { async getUserMedia(value) {
    constraints = value;
    if (denied) throw Object.assign(new Error(), { name: "NotAllowedError" });
    if (missingDevice && value.audio.deviceId) throw new Error("The object can not be found here.");
    return stream;
  } } },
  performance: { now: () => readTime },
  requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
  cancelAnimationFrame(id) { frames.delete(id); },
  window: { AudioContext: MockAudioContext, addEventListener() {} },
});
const avatarCode = fs.readFileSync("web/js/avatar2d.js", "utf8").replace(/^export /gm, "");
const Avatar2D = vm.runInContext(`${avatarCode}\nAvatar2D;`, context);
const element = () => ({ style: { setProperty() {} }, setAttribute() {} });
const elements = new Map();
const host = {
  set innerHTML(markup) {
    elements.clear();
    for (const [, id] of markup.matchAll(/\bid="([^"]+)"/g)) {
      elements.set(`#${id}`, { ...element(), children: Array.from({ length: 6 }, element) });
    }
  },
  querySelector: () => ({ ...element(), querySelector: id => elements.get(id) || null }),
};
const avatar = new Avatar2D(host, "mika");
context.setupAvatar = () => avatar;
const code = fs.readFileSync("web/js/live.js", "utf8").replace(/^import .*\n/gm, "");
vm.runInContext(code, context);

(async () => {
  await nodes["#present"].handler();
  assert.equal(nodes["#leaveFullscreen"].hidden, false);
  assert.equal(focused, "#leaveFullscreen");
  await nodes["#leaveFullscreen"].handler();
  assert.equal(nodes["#leaveFullscreen"].hidden, true);
  assert.equal(focused, "#present");
  nodes["#previewMouth"].handler();
  advance(100);
  advance(116);
  assert(avatar.mouth.o > 0.1);
  assert(constraints === undefined);
  advance(1800);
  assert.equal(avatar.amp, 0);
  await nodes["#mic"].handler();
  assert.equal(constraints.audio.deviceId.exact, "test-microphone");
  assert.equal(constraints.audio.noiseSuppression, true);
  assert.equal(constraints.audio.autoGainControl, false);
  assert.equal(constraints.video, false);
  advance(6000);
  assert.match(nodes["#status"].textContent, /Сигнал почти нулевой/);
  // Непериодический шум слышен микрофону, но не двигает рот.
  signal = () => 0.035 * noise();
  for (let time = 6016; time < 6300; time += 16) advance(time);
  assert(nodes["#micLevel"].value > 0);
  assert.equal(avatar.amp, 0);
  // Даже сильный звук с периодом не принят за речь, если он слишком короткий.
  signal = i => 2 * voice(i);
  advance(6300);
  advance(6316);
  advance(6332);
  signal = () => 0;
  advance(6348);
  assert.equal(avatar.amp, 0);
  assert.equal(nodes["#speechState"].textContent, "Пауза");
  signal = voice;
  for (let time = 6364; time < 6800; time += 16) advance(time);
  assert(avatar.mouth.o > 0.1);
  assert(nodes["#micLevel"].value > 0);
  assert.equal(avatar.viseme, "A");
  assert.equal(nodes["#speechState"].textContent, "Речь");
  signal = () => 0.035 * noise();
  for (let time = 6816; time < 7300; time += 16) advance(time);
  assert(avatar.mouth.o < 0.01);
  assert.equal(nodes["#speechState"].textContent, "Пауза");
  await nodes["#mic"].handler();
  assert(stopped && closed);
  assert.deepEqual([...frames.keys()], [avatar.raf]);
  missingDevice = true;
  await nodes["#mic"].handler();
  assert.equal(constraints.audio.deviceId, undefined);
  assert.equal(constraints.audio.noiseSuppression, true);
  assert.equal(nodes["#micDevice"].value, "");
  await nodes["#mic"].handler();
  denied = true;
  await nodes["#mic"].handler();
  assert.equal(nodes["#mic"].disabled, false);
  assert.match(nodes["#status"].textContent, /Разрешите микрофон/);
  console.log("Live microphone: voice, noise and short transients, mouth release, device fallback and permission OK");
})().catch(error => { console.error(error); process.exitCode = 1; });
