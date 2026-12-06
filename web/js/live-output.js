const MESSAGE = "emotion-avatar:studio-state";

export function attachStreamWindow(avatar) {
  const button = document.querySelector("#streamWindow");
  const status = document.querySelector("#streamStatus");
  let output;
  let timer;

  function publish() {
    if (!output || output.closed) {
      clearInterval(timer);
      return;
    }
    output.postMessage({
      type: MESSAGE,
      character: avatar.character,
      emotion: avatar.emotion,
      viseme: avatar.viseme,
      mouth: avatar.amp,
    }, location.origin);
  }

  button.addEventListener("click", () => {
    output = window.open("/studio/output", "emotionAvatarOutput", "popup,width=600,height=720");
    if (!output) {
      status.textContent = "Браузер заблокировал окно. Разрешите всплывающие окна для этой страницы.";
      return;
    }
    output.focus();
    status.textContent = "В OBS выберите окно «Аватар для стрима» и добавьте микрофон отдельно.";
    clearInterval(timer);
    timer = setInterval(publish, 33);
  });
  window.addEventListener("pagehide", () => clearInterval(timer));
  window.addEventListener("pageshow", () => {
    if (output && !output.closed) {
      clearInterval(timer);
      timer = setInterval(publish, 33);
    }
  });
  button.disabled = false;
}

export function receiveStreamState(avatar) {
  const source = window.opener;
  let deadline;
  window.addEventListener("message", (event) => {
    const state = event.data;
    if (!source || event.source !== source || event.origin !== location.origin ||
        state?.type !== MESSAGE || !Number.isFinite(state.mouth)) return;
    avatar.setCharacter(state.character);
    if (avatar.emotion !== state.emotion) avatar.setEmotion(state.emotion);
    avatar.setViseme(state.viseme);
    avatar.setMouthOpen(state.mouth);
    clearTimeout(deadline);
    deadline = setTimeout(() => {
      avatar.setEmotion("no_emotion");
      avatar.setMouthOpen(0);
    }, 1000);
  });
}
