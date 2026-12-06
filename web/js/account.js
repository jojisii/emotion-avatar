export async function accountRequest(path = "", method = "GET", body) {
  const response = await fetch(`/account${path}`, {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Проверьте введённые данные.");
  return data;
}

const GUEST_ACCESS = "avatar.guest.lastVisit";
const RECENT_VISIT_MS = 30 * 24 * 60 * 60 * 1000;

function recentGuestVisit(now = Date.now()) {
  try {
    const saved = Number(localStorage.getItem(GUEST_ACCESS));
    return saved > 0 && saved <= now && now - saved < RECENT_VISIT_MS;
  } catch {
    return false;
  }
}

function rememberGuest() {
  try { localStorage.setItem(GUEST_ACCESS, String(Date.now())); } catch {}
}

export function setupAccount(container, onChange = () => {}, { offerEntry = true } = {}) {
  container.innerHTML = `
    <div class="account-toolbar">
      <button type="button" class="btn btn-ghost" data-enter hidden>Войти</button>
      <span class="account-name" data-username hidden></span>
      <button type="button" class="btn btn-ghost" data-logout hidden>Выйти</button>
      <span class="hint" role="status" data-account-status></span>
    </div>`;
  const dialog = document.createElement("dialog");
  dialog.className = "entry-dialog";
  dialog.setAttribute("aria-labelledby", "entryTitle");
  dialog.innerHTML = `
    <div class="entry-content">
      <header>
        <h2 id="entryTitle">Добро пожаловать</h2>
        <p data-intro>Войдите, чтобы сохранять голос и диалоги, или продолжите гостем.</p>
      </header>
      <div class="entry-actions" data-choices>
        <button type="button" class="btn btn-primary" data-mode="login">Войти</button>
        <button type="button" class="btn btn-ghost" data-mode="register">Зарегистрироваться</button>
        <button type="button" class="btn btn-ghost" data-guest>Продолжить гостем</button>
      </div>
      <form class="account-fields" hidden>
        <label>Логин <input name="username" maxlength="32" minlength="3" pattern="[A-Za-z0-9._\\-]+" autocomplete="username" required></label>
        <label>Пароль <input name="password" type="password" minlength="8" maxlength="128" autocomplete="current-password" required></label>
        <div class="entry-actions">
          <button type="submit" class="btn btn-primary">Войти</button>
          <button type="button" class="btn btn-ghost" data-back>Назад</button>
        </div>
      </form>
      <p class="hint" role="status"></p>
    </div>`;
  document.body.append(dialog);

  const enter = container.querySelector("[data-enter]");
  const username = container.querySelector("[data-username]");
  const logout = container.querySelector("[data-logout]");
  const toolbarStatus = container.querySelector("[data-account-status]");
  const choices = dialog.querySelector("[data-choices]");
  const intro = dialog.querySelector("[data-intro]");
  const title = dialog.querySelector("h2");
  const form = dialog.querySelector("form");
  const password = form.querySelector('[name="password"]');
  const submit = form.querySelector('[type="submit"]');
  const status = dialog.querySelector("[role=status]");
  let mode = "";
  let account = { username: null, has_voice: false };

  function showMode(next = "") {
    mode = next;
    form.hidden = !mode;
    choices.hidden = Boolean(mode);
    const register = mode === "register";
    title.textContent = register ? "Создать аккаунт" : mode ? "Вход в аккаунт" : "Добро пожаловать";
    intro.textContent = register ? "Укажите логин латиницей и пароль от восьми символов."
      : mode ? "Введите логин и пароль, чтобы открыть свой голос и диалоги."
        : "Войдите, чтобы сохранять голос и диалоги, или продолжите гостем.";
    password.autocomplete = register ? "new-password" : "current-password";
    submit.textContent = register ? "Зарегистрироваться" : "Войти";
    status.textContent = "";
    if (mode) form.querySelector('[name="username"]').focus();
  }

  function showEntry() {
    showMode();
    if (!dialog.open) dialog.showModal();
  }

  async function show(user) {
    account = user;
    const signedIn = Boolean(user.username);
    enter.hidden = signedIn;
    username.hidden = logout.hidden = !signedIn;
    username.textContent = user.username || "";
    toolbarStatus.textContent = "";
    await onChange(user);
  }

  enter.addEventListener("click", showEntry);
  for (const button of choices.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => showMode(button.dataset.mode));
  }
  dialog.querySelector("[data-back]").addEventListener("click", () => showMode());
  function visitAsGuest() {
    rememberGuest();
    dialog.close();
    if (!account.username) enter.focus();
  }
  dialog.querySelector("[data-guest]").addEventListener("click", visitAsGuest);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    visitAsGuest();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || !mode) return;
    submit.disabled = true;
    try {
      const user = await accountRequest(`/${mode}`, "POST", Object.fromEntries(new FormData(form)));
      try { localStorage.removeItem(GUEST_ACCESS); } catch {}
      form.reset();
      await show(user);
      dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try {
      await show(await accountRequest("/logout", "POST"));
      try { localStorage.removeItem(GUEST_ACCESS); } catch {}
      if (offerEntry) showEntry();
    } catch (error) {
      toolbarStatus.textContent = error.message;
    } finally {
      logout.disabled = false;
    }
  });
  return accountRequest().then(async (user) => {
    await show(user);
    if (!user.username && offerEntry) {
      if (recentGuestVisit()) rememberGuest();
      else showEntry();
    }
  }).catch((error) => {
    enter.hidden = false;
    toolbarStatus.textContent = error.message;
  });
}
