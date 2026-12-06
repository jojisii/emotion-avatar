const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { createContext, runInContext } = require("node:vm");

const script = readFileSync(join(__dirname, "../web/widget.js"), "utf8");

function element(tagName) {
  const attributes = new Map();
  const svg = { style: {} };
  return {
    tagName,
    style: {},
    children: [],
    handlers: {},
    contentWindow: tagName === "iframe" ? {} : undefined,
    appendChild(child) { this.children.push(child); },
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name); },
    querySelector(selector) { return selector === "svg" ? svg : null; },
    addEventListener(name, handler) { this.handlers[name] = handler; },
  };
}

test("the widget opens the avatar server from a different host page", () => {
  const avatarOrigin = "https://avatar.example.test";
  const hostOrigin = "https://school.example.test";
  const text = "Привет & ты готов?";
  const document = {
    currentScript: { src: avatarOrigin + "/widget.js?v=1", dataset: { text, engine: "silero" } },
    body: null,
    createElement: element,
    addEventListener(name, handler) { this[name] = handler; },
  };
  const window = {
    innerWidth: 1200,
    addEventListener(name, handler) { this[name] = handler; },
  };
  const context = createContext({
    document,
    window,
    location: new URL(hostOrigin + "/lesson/"),
    URL,
    requestAnimationFrame: (handler) => handler(),
    setTimeout: (handler) => handler(),
  });

  runInContext(script, context);
  document.body = element("body");
  document.DOMContentLoaded();
  runInContext(script, context);
  assert.equal(document.body.children.length, 2);

  const [panel, launcher] = document.body.children;
  assert.equal(launcher.type, "button");
  assert.equal(launcher.getAttribute("aria-expanded"), "false");
  assert.equal(panel.children.length, 0);

  launcher.handlers.click();
  const [frame] = panel.children;
  const url = new URL(frame.src);
  assert.equal(url.origin, avatarOrigin);
  assert.equal(url.pathname, "/embed");
  assert.equal(url.searchParams.get("text"), text);
  assert.equal(url.searchParams.get("engine"), "silero");
  assert.match(frame.getAttribute("allow"), /autoplay/);
  assert.equal(launcher.getAttribute("aria-expanded"), "true");

  const closeMessage = { data: { type: "emotion-avatar:close" } };
  window.message({ ...closeMessage, source: frame.contentWindow, origin: hostOrigin });
  window.message({ ...closeMessage, source: {}, origin: avatarOrigin });
  assert.equal(launcher.getAttribute("aria-expanded"), "true");

  window.message({ ...closeMessage, source: frame.contentWindow, origin: avatarOrigin });
  assert.equal(launcher.getAttribute("aria-expanded"), "false");
  assert.equal(panel.style.display, "none");
});
