const CONTAINER_ID = "toast-container";
const DEFAULT_DURATION = 2000;
const FADE_DURATION = 300;

const TOAST_ICONS = {
  success: "✓",
  error: "✕",
  info: "ℹ"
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
  const isDuplicate = [...container.querySelectorAll(".toast-message")]
    .some((el) => el.textContent === text);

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
  danger = true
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
    okBtn.className = danger ? "primary confirm-submit confirm-danger-btn" : "primary confirm-submit";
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