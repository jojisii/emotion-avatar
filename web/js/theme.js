// Светлая / тёмная тема.
// Порядок выбора: ?theme=light|dark в адресе (для виджета) → сохранённый выбор → системная тема.
// Скрипт подключается в <head> обычным (не module) тегом, чтобы тема применилась до отрисовки — без «вспышки».
(function () {
  var KEY = "avatarTheme";
  var root = document.documentElement;
  var forced = null;
  try {
    var q = new URLSearchParams(location.search).get("theme");
    if (q === "light" || q === "dark") forced = q;
  } catch (e) {}

  function stored() {
    try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; } catch (e) { return null; }
  }
  function system() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function apply(theme) {
    root.setAttribute("data-theme", theme);
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", theme);
    var btn = document.getElementById("themeToggle");
    if (btn) {
      btn.textContent = theme === "light" ? "🌙" : "☀️";
      btn.setAttribute("aria-label", theme === "light" ? "Включить тёмную тему" : "Включить светлую тему");
      btn.title = btn.getAttribute("aria-label");
    }
    // сообщаем странице (например, 3D-сцене), если ей нужно перекраситься
    try { window.dispatchEvent(new CustomEvent("themechange", { detail: theme })); } catch (e) {}
  }
  var current = forced || stored() || system();
  apply(current);

  // следуем за системой, пока человек сам ничего не выбрал
  if (!forced && window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: light)");
    var onChange = function () { if (!stored()) apply(system()); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
  }
  if (!forced && window.addEventListener) {
    window.addEventListener("storage", function (event) {
      if (event.key === KEY) apply(stored() || system());
    });
  }

  function addButton() {
    if (root.hasAttribute("data-no-theme-toggle") || document.getElementById("themeToggle")) return;
    var btn = document.createElement("button");
    btn.id = "themeToggle";
    btn.type = "button";
    btn.className = "theme-toggle";
    btn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      try { localStorage.setItem(KEY, next); } catch (e) {}
      apply(next);
    });
    // В рабочих режимах кнопка располагается справа от навигации.
    var close = document.getElementById("closeBtn");
    var bar = document.querySelector(".mode-header") || document.querySelector(".topbar");
    if (close && close.parentNode) {
      close.parentNode.insertBefore(btn, close);
    } else if (bar) {
      bar.appendChild(btn);
    } else {
      btn.className += " theme-toggle-float";
      document.body.appendChild(btn);
    }
    apply(root.getAttribute("data-theme"));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addButton);
  else addButton();
})();
