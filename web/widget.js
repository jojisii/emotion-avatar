(function () {
  var script = document.currentScript;
  if (!script || window.__emotionAvatarWidget) {
    return;
  }
  window.__emotionAvatarWidget = true;

  var embedURL = new URL("/embed", script.src);

  // Настройки вставки: <script src=".../widget.js" data-avatar="haru" data-engine="silero" ...></script>
  //   data-avatar   mika | yuki | haru | mimi (2D)  или  robot | ... (3D, вместе с data-mode="3d")
  //   data-engine   edge | silero | f5      data-voice  id голоса (например baya, aidar, female)
  //   data-mode     2d | 3d                 data-text   текст по умолчанию
  //   data-position right | left            data-open   "true" — открыть панель сразу
  //   data-theme    light | dark            (по умолчанию — как в системе посетителя)
  var cfg = script.dataset || {};
  var isLight = cfg.theme ? cfg.theme === "light" : !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches);
  var side = cfg.position === "left" ? "left" : "right";
  var open = false;
  var iframe = null;
  var panel = document.createElement("div");
  var launcher = document.createElement("button");
  launcher.type = "button";

  var FACE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"></circle><path d="M9 10.2v.01M15 10.2v.01"></path><path d="M8.6 14c1 1.5 2.1 2.2 3.4 2.2s2.4-.7 3.4-2.2"></path></svg>';
  var CLOSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"></path></svg>';

  function applyLayout() {
    var mobile = window.innerWidth < 560;
    var right = mobile ? 12 : 22;
    var bottom = mobile ? 14 : 22;

    launcher.style[side] = right + "px";
    launcher.style.bottom = bottom + "px";
    launcher.style.width = "58px";
    launcher.style.height = "58px";

    panel.style[side] = right + "px";
    panel.style.bottom = (bottom + 70) + "px";
    panel.style.width = mobile ? "calc(100vw - " + (right * 2) + "px)" : "398px";
    panel.style.height = mobile ? "calc(100vh - " + (bottom + 92) + "px)" : "740px";
    panel.style.maxHeight = "calc(100vh - " + (bottom + 92) + "px)";
  }

  Object.assign(launcher.style, {
    position: "fixed",
    zIndex: "2147483000",
    border: "0",
    borderRadius: "50%",
    padding: "0",
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
    background: "linear-gradient(135deg, #c6afdd, #dabbd5)",
    color: "#302036",
    boxShadow: "0 14px 34px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)",
    transition: "transform 0.18s ease, box-shadow 0.18s ease",
    outline: "none",
    font: "inherit",
  });
  launcher.innerHTML = FACE_ICON;
  launcher.setAttribute("aria-label", "Открыть эмоционального аватара");
  launcher.setAttribute("aria-expanded", "false");
  launcher.querySelector("svg").style.width = "30px";
  launcher.querySelector("svg").style.height = "30px";

  Object.assign(panel.style, {
    position: "fixed",
    zIndex: "2147483000",
    background: isLight ? "#f3edf6" : "#1b1622",
    border: "1px solid rgba(193, 172, 210, 0.24)",
    borderRadius: "22px",
    boxShadow: "0 30px 80px rgba(0, 0, 0, 0.6)",
    overflow: "hidden",
    display: "none",
    opacity: "0",
    transform: "translateY(14px) scale(0.97)",
    transformOrigin: "bottom " + side,
    transition: "opacity 0.22s ease, transform 0.22s ease",
    pointerEvents: "none",
  });

  function ensureIframe() {
    if (iframe) {
      return;
    }
    iframe = document.createElement("iframe");
    ["avatar", "engine", "voice", "mode", "text", "emotion", "theme"].forEach(function (key) {
      if (cfg[key]) {
        embedURL.searchParams.set(key, cfg[key]);
      }
    });
    iframe.src = embedURL.href;
    iframe.title = "Эмоциональный аватар";
    iframe.setAttribute("allow", "autoplay; clipboard-write");
    Object.assign(iframe.style, {
      width: "100%",
      height: "100%",
      border: "0",
      display: "block",
      background: isLight ? "#f3edf6" : "#1b1622",
    });
    panel.appendChild(iframe);
  }

  function setOpen(next) {
    open = next;
    applyLayout();
    ensureIframe();

    if (open) {
      panel.style.display = "block";
      launcher.innerHTML = CLOSE_ICON;
      launcher.querySelector("svg").style.width = "24px";
      launcher.querySelector("svg").style.height = "24px";
      launcher.setAttribute("aria-label", "Закрыть эмоционального аватара");
      launcher.setAttribute("aria-expanded", "true");
      requestAnimationFrame(function () {
        panel.style.opacity = "1";
        panel.style.transform = "translateY(0) scale(1)";
        panel.style.pointerEvents = "auto";
      });
    } else {
      panel.style.opacity = "0";
      panel.style.transform = "translateY(14px) scale(0.97)";
      panel.style.pointerEvents = "none";
      launcher.innerHTML = FACE_ICON;
      launcher.querySelector("svg").style.width = "30px";
      launcher.querySelector("svg").style.height = "30px";
      launcher.setAttribute("aria-label", "Открыть эмоционального аватара");
      launcher.setAttribute("aria-expanded", "false");
      setTimeout(function () {
        if (!open) {
          panel.style.display = "none";
        }
      }, 230);
    }
  }

  launcher.addEventListener("click", function () {
    setOpen(!open);
  });
  launcher.addEventListener("mouseenter", function () {
    launcher.style.transform = "scale(1.06)";
    launcher.style.boxShadow = "0 18px 42px rgba(0, 0, 0, 0.5)";
  });
  launcher.addEventListener("mouseleave", function () {
    launcher.style.transform = "scale(1)";
    launcher.style.boxShadow = "0 14px 34px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255,255,255,0.45)";
  });

  window.addEventListener("message", function (event) {
    if (iframe && event.source === iframe.contentWindow && event.origin === embedURL.origin &&
        event.data && event.data.type === "emotion-avatar:close") {
      setOpen(false);
    }
  });

  window.addEventListener("resize", applyLayout);

  function mount() {
    applyLayout();
    document.body.appendChild(panel);
    document.body.appendChild(launcher);

    if (cfg.open === "true" || /(?:\?|&)widget=open(?:&|$)/.test(location.search)) {
      setOpen(true);
    }
  }

  if (document.body) {
    mount();
  } else {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  }
})();
