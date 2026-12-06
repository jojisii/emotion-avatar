const form = document.querySelector("#generationForm");
const status = document.querySelector("#generationStatus");
const editor = document.querySelector("#textInput");
const emotion = document.querySelector("#emotionSelect");
const button = form.querySelector("button");
let lastDraft;

function draftSettings() {
  return {
    topic: document.querySelector("#generationTopic").value.trim(),
    genre: document.querySelector("#generationGenre").value,
    tone: document.querySelector("#generationTone").value,
    details: document.querySelector("#generationDetails").value.trim(),
  };
}

function updateButton() {
  const canVary = lastDraft?.provider === "ollama" && lastDraft.key === JSON.stringify(draftSettings());
  button.textContent = canVary ? "Другой вариант" : "Создать черновик";
}

form.addEventListener("input", updateButton);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  const originalText = editor.value;
  const settings = draftSettings();
  const key = JSON.stringify(settings);
  button.disabled = true;
  status.textContent = "Готовлю черновик…";
  try {
    const response = await fetch("/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...settings,
        previous: lastDraft?.provider === "ollama" && lastDraft.key === key ? lastDraft.text : "",
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(typeof data.detail === "string" ? data.detail : "Проверьте тему, жанр и тон.");
    }
    lastDraft = { key, text: data.text, provider: data.provider };
    const source = data.provider === "ollama" ? `Модель ${data.model}.` : "Шаблонный режим.";
    if (editor.value !== originalText || emotion.disabled) {
      status.textContent = `${source} Черновик для копирования: ${data.text}`;
      return;
    }
    editor.value = data.text;
    emotion.value = "auto";
    emotion.dispatchEvent(new Event("change"));
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    status.textContent = `${source} Черновик можно отредактировать и озвучить.`;
  } catch (error) {
    status.textContent = error.message || "Не удалось создать текст.";
  } finally {
    button.disabled = false;
    updateButton();
  }
});
