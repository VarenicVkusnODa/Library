const CONTAINER_ID = "toast-container";
const DEFAULT_DURATION = 2000;
const FADE_DURATION = 300;

const TOAST_ICONS = {
  success: "✓",
  error: "✕",
  info: "ℹ",
};

const EYE_ICONS = {
  show: `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  `,
  hide: `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  `,
  sparkle: `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v3m0 12v3M3 12h3m12 0h3m-3.6-6.4-2.1 2.1m-6.6 6.6-2.1 2.1m0-10.8 2.1 2.1m6.6 6.6 2.1 2.1"/>
    </svg>
  `,
  copy: `
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>
  `,
  check: `
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  `,
  info: `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="16" x2="12" y2="12"/>
      <line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
  `,
};

function getContainer() {
  let container = document.getElementById(CONTAINER_ID);
  if (!container) {
    container = document.createElement("div");
    container.id = CONTAINER_ID;
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(message, type = "info", duration = DEFAULT_DURATION) {
  const text = String(message ?? "").trim();
  if (!text) return null;

  const container = getContainer();
  const isDuplicate = [...container.querySelectorAll(".toast-message")].some(
    (el) => el.textContent === text
  );

  if (isDuplicate) return null;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", "alert");

  const iconEl = document.createElement("span");
  iconEl.className = "toast-icon";
  iconEl.textContent = TOAST_ICONS[type] || TOAST_ICONS.info;

  const messageEl = document.createElement("span");
  messageEl.className = "toast-message";
  messageEl.textContent = text;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.setAttribute("aria-label", "Закрыть");
  closeBtn.textContent = "×";

  toast.append(iconEl, messageEl, closeBtn);
  container.appendChild(toast);

  let timerId = null;
  let isClosing = false;

  const close = () => {
    if (isClosing) return;
    isClosing = true;
    clearTimeout(timerId);

    toast.classList.remove("toast-visible");
    toast.classList.add("toast-hiding");
    setTimeout(() => toast.remove(), FADE_DURATION);
  };

  closeBtn.addEventListener("click", close);

  requestAnimationFrame(() => {
    toast.classList.add("toast-visible");
    timerId = setTimeout(close, Math.max(0, duration - FADE_DURATION));
  });

  return toast;
}

export function showConfirm({
  title = "Подтверждение",
  message = "Вы уверены?",
  confirmText = "Удалить",
  danger = true,
} = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop confirm-backdrop";

    const modal = document.createElement("div");
    modal.className = "modal confirm-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");

    const head = document.createElement("div");
    head.className = "modal-head confirm-head";

    const titleEl = document.createElement("h3");
    titleEl.textContent = title;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-close";
    closeBtn.setAttribute("aria-label", "Закрыть");
    closeBtn.textContent = "✕";

    head.append(titleEl, closeBtn);

    const textEl = document.createElement("p");
    textEl.className = "confirm-text";
    textEl.textContent = message;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = danger
      ? "primary confirm-submit confirm-danger-btn"
      : "primary confirm-submit";
    okBtn.textContent = confirmText;

    modal.append(head, textEl, okBtn);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    requestAnimationFrame(() => backdrop.classList.add("is-visible"));

    const close = (result) => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.classList.remove("is-visible");
      setTimeout(() => backdrop.remove(), 180);
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") close(false);
    };

    closeBtn.addEventListener("click", () => close(false));
    okBtn.addEventListener("click", () => close(true));
    document.addEventListener("keydown", onKeyDown);

    okBtn.focus();
  });
}

function createPasswordModal({ title, login }) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop confirm-backdrop password-modal-backdrop";

  const modal = document.createElement("section");
  modal.className = "modal confirm-modal password-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");

  const head = document.createElement("div");
  head.className = "modal-head confirm-head";

  const heading = document.createElement("h3");
  heading.textContent = title;

  const close = document.createElement("button");
  close.type = "button";
  close.className = "modal-close";
  close.setAttribute("aria-label", "Закрыть");
  close.textContent = "✕";

  head.append(heading, close);

  const accountWrap = document.createElement("div");
  accountWrap.className = "password-account-wrap";

  const accountBadge = document.createElement("span");
  accountBadge.className = "password-account-badge";

  const accountDot = document.createElement("span");
  accountDot.className = "password-account-dot";

  const accountText = document.createElement("span");
  accountText.append("Учётная запись: ");

  const loginText = document.createElement("b");
  loginText.textContent = String(login ?? "");
  accountText.append(loginText);

  accountBadge.append(accountDot, accountText);
  accountWrap.append(accountBadge);

  modal.append(head, accountWrap);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);

  requestAnimationFrame(() => backdrop.classList.add("is-visible"));

  return { backdrop, modal, close };
}

function makePassword(length = 20) {
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%*-_",
  ];
  const alphabet = sets.join("");
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);

  const chars = sets.map((set, index) => set[bytes[index] % set.length]);

  for (let i = chars.length; i < length; i += 1) {
    chars.push(alphabet[bytes[i] % alphabet.length]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const swap = new Uint32Array(1);
    crypto.getRandomValues(swap);
    const j = swap[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join("");
}

function attachPasswordToggle(input) {
  const wrap = document.createElement("div");
  wrap.className = "password-input-wrap";

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "password-eye-btn";
  toggle.setAttribute("aria-label", "Показать пароль");
  toggle.innerHTML = EYE_ICONS.show;

  toggle.addEventListener("click", () => {
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    toggle.innerHTML = isHidden ? EYE_ICONS.hide : EYE_ICONS.show;
    toggle.setAttribute(
      "aria-label",
      isHidden ? "Скрыть пароль" : "Показать пароль"
    );
  });

  wrap.append(input, toggle);
  return { wrap, toggle };
}

export function showPasswordChangeDialog({ login }) {
  return new Promise((resolve) => {
    const { backdrop, modal, close } = createPasswordModal({
      title: "Изменение пароля",
      login,
    });

    const form = document.createElement("form");
    form.className = "password-modal-form";

    const passwordGroup = document.createElement("div");
    passwordGroup.className = "password-field-group";

    const passwordTop = document.createElement("div");
    passwordTop.className = "password-label-row";

    const passwordLabel = document.createElement("label");
    passwordLabel.className = "password-modal-label";
    passwordLabel.htmlFor = "new-password-field";
    passwordLabel.textContent = "Новый пароль";

    const generateButton = document.createElement("button");
    generateButton.type = "button";
    generateButton.className = "password-generate-pill";
    generateButton.innerHTML = `${EYE_ICONS.sparkle}<span>Сгенерировать</span>`;

    passwordTop.append(passwordLabel, generateButton);

    const passwordInput = document.createElement("input");
    passwordInput.id = "new-password-field";
    passwordInput.type = "password";
    passwordInput.name = "new_password";
    passwordInput.minLength = 12;
    passwordInput.maxLength = 72;
    passwordInput.required = true;
    passwordInput.autocomplete = "new-password";
    passwordInput.placeholder = "Минимум 12 символов";

    const { wrap: passwordWrap, toggle: togglePassword } =
      attachPasswordToggle(passwordInput);

    generateButton.addEventListener("click", () => {
      passwordInput.value = makePassword();
      passwordInput.type = "text";
      togglePassword.innerHTML = EYE_ICONS.hide;
      togglePassword.setAttribute("aria-label", "Скрыть пароль");
      passwordInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    passwordGroup.append(passwordTop, passwordWrap);

    const adminGroup = document.createElement("div");
    adminGroup.className = "password-field-group";

    const adminLabel = document.createElement("label");
    adminLabel.className = "password-modal-label";
    adminLabel.htmlFor = "admin-password-field";
    adminLabel.textContent = "Ваш пароль администратора";

    const adminInput = document.createElement("input");
    adminInput.id = "admin-password-field";
    adminInput.type = "password";
    adminInput.name = "admin_password";
    adminInput.required = true;
    adminInput.autocomplete = "current-password";
    adminInput.placeholder = "Введите текущий пароль для подтверждения";

    const { wrap: adminWrap } = attachPasswordToggle(adminInput);
    adminGroup.append(adminLabel, adminWrap);

    const note = document.createElement("div");
    note.className = "password-info-box";
    note.innerHTML = `<span class="password-info-icon">${EYE_ICONS.info}</span><span>Пароль сохраняется только в виде хеша, старые сессии пользователя будут завершены, а новый пароль отобразится один раз.</span>`;

    const actions = document.createElement("div");
    actions.className = "password-modal-actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "secondary";
    cancelButton.textContent = "Отмена";

    const submitButton = document.createElement("button");
    submitButton.type = "submit";
    submitButton.className = "primary confirm-submit";
    submitButton.textContent = "Сохранить пароль";

    actions.append(cancelButton, submitButton);
    form.append(passwordGroup, adminGroup, note, actions);
    modal.append(form);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      backdrop.classList.remove("is-visible");
      setTimeout(() => backdrop.remove(), 180);
      resolve(value);
    };

    const onKeyDown = (event) => {
      if (event.key === "Escape") finish(null);
    };

    close.addEventListener("click", () => finish(null));
    cancelButton.addEventListener("click", () => finish(null));

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;

      if (passwordInput.value.length < 12 || passwordInput.value.length > 128) {
        passwordInput.setCustomValidity(
          "Пароль должен содержать от 12 до 128 символов"
        );
        passwordInput.reportValidity();
        passwordInput.setCustomValidity("");
        return;
      }

      finish({
        newPassword: passwordInput.value,
        adminPassword: adminInput.value,
      });
    });

    document.addEventListener("keydown", onKeyDown);
    passwordInput.focus();
  });
}

export function showPasswordResultDialog({ login, password }) {
  return new Promise((resolve) => {
    const { backdrop, modal, close } = createPasswordModal({
      title: "Пароль обновлён",
      login,
    });

    const note = document.createElement("div");
    note.className = "password-info-box warning";
    note.innerHTML = `<span class="password-info-icon">${EYE_ICONS.info}</span><span>Скопируйте новый пароль сейчас и передайте пользователю. После закрытия окна посмотреть его повторно будет невозможно.</span>`;

    const row = document.createElement("div");
    row.className = "password-result-box";

    const value = document.createElement("input");
    value.type = "text";
    value.readOnly = true;
    value.value = password;
    value.autocomplete = "off";
    value.spellcheck = false;

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "secondary password-copy-btn";
    copy.innerHTML = `${EYE_ICONS.copy}<span>Копировать</span>`;

    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(password);
      } catch {
        value.select();
        const copied = document.execCommand("copy");
        if (!copied) {
          showToast(
            "Не удалось скопировать пароль. Выделите его и скопируйте вручную.",
            "error"
          );
          return;
        }
      }

      copy.classList.add("is-copied");
      copy.innerHTML = `${EYE_ICONS.check}<span>Скопировано</span>`;
      showToast("Пароль скопирован", "success");
    });

    row.append(value, copy);

    const done = document.createElement("button");
    done.type = "button";
    done.className = "primary confirm-submit password-result-done";
    done.textContent = "Готово";

    modal.append(note, row, done);

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      backdrop.classList.remove("is-visible");
      setTimeout(() => backdrop.remove(), 180);
      resolve();
    };

    const onKeyDown = (event) => {
      if (event.key === "Escape") finish();
    };

    close.addEventListener("click", finish);
    done.addEventListener("click", finish);
    document.addEventListener("keydown", onKeyDown);

    value.focus();
    value.select();
  });
}