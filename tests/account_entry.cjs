const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync("web/js/account.js", "utf8").replace(/^export /gm, "");
const day = 24 * 60 * 60 * 1000;

function element() {
  const children = new Map();
  return {
    addEventListener(event, callback) { this[event] = callback; },
    setAttribute() {},
    querySelector(selector) {
      if (!children.has(selector)) children.set(selector, element());
      return children.get(selector);
    },
    querySelectorAll() { return this.choices; },
    focus() {},
    reset() {},
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

async function visit(storage, now, { username = null, offerEntry = true } = {}) {
  const dialog = element();
  const choices = dialog.querySelector("[data-choices]");
  choices.choices = ["login", "register"].map(mode => ({ ...element(), dataset: { mode } }));
  const toolbar = element();
  const observed = [];
  const requests = [];
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const setupAccount = vm.runInNewContext(`${source}\nsetupAccount;`, {
    document: { createElement: () => dialog, body: { append() {} } },
    localStorage,
    Date: { now: () => now },
    FormData: class { *[Symbol.iterator]() { yield ["username", "alice"]; yield ["password", "test-password"]; } },
    async fetch(path) {
      requests.push(path);
      return Response.json({ username: path === "/account/login" ? "alice" : username, has_voice: false });
    },
  });
  await setupAccount(toolbar, user => observed.push(user.username), { offerEntry });
  return { dialog, toolbar, choices, observed, requests };
}

test("first visit asks for a mode, recent guests skip the dialog, expired guests see it again", async () => {
  const storage = new Map();
  const first = await visit(storage, 60 * day);
  assert.equal(first.dialog.open, true);
  first.dialog.querySelector("[data-guest]").click();
  assert.equal(first.dialog.open, false);

  const returning = await visit(storage, 80 * day);
  assert.equal(returning.dialog.open, false);
  assert.equal((await visit(storage, 100 * day)).dialog.open, false);
  assert.equal((await visit(storage, 131 * day)).dialog.open, true);
});

test("login is available on demand, while established sessions and embeds skip the first visit dialog", async () => {
  const storage = new Map();
  const signedIn = await visit(storage, 60 * day, { username: "alice" });
  assert.equal(signedIn.dialog.open, false);
  assert.equal(signedIn.toolbar.querySelector("[data-username]").textContent, "alice");
  assert.equal((await visit(storage, 60 * day, { offerEntry: false })).dialog.open, false);

  const first = await visit(storage, 60 * day);
  first.choices.choices[0].click();
  const form = first.dialog.querySelector("form");
  assert.equal(form.hidden, false);
  await form.submit({ preventDefault() {} });
  assert.deepEqual(first.requests, ["/account", "/account/login"]);
  assert.deepEqual(first.observed, [null, "alice"]);
  assert.equal(first.dialog.open, false);
});
