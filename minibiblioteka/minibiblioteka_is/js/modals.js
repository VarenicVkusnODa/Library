const CONTAINER_ID = "toast-container";
const DEFAULT_DURATION = 2000; 
const FADE_DURATION = 300; // анимации исчезновения

function ensureContainer() {
  let container = document.getElementById(CONTAINER_ID);
  if (!container) {
    container = document.createElement("div");
    container.id = CONTAINER_ID;
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  return container;
}

/**
 * Показать уведомление
 * @param {string} message - текст уведомления
 * @param {'success'|'error'|'info'} type - тип уведомления
 * @param {number} duration - время показа в мс (по умолчанию 5000)
 */
export function showToast(message, type = "info", duration = DEFAULT_DURATION) {
  const container = ensureContainer();

  // Проверка на дубликаты: если такое же уведомление уже висит на экране, не показываем новое
  const existingMessages = Array.from(container.querySelectorAll(".toast-message"));
  if (existingMessages.some(el => el.textContent === message)) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", "alert");

  // Иконка в зависимости от типа
  const icons = {
    success: "✓",
    error: "✕",
    info: "ℹ"
  };

  toast.innerHTML = `
    <span class="toast-icon">${icons[type] || icons.info}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
    <button class="toast-close" aria-label="Закрыть">×</button>
  `;

  container.appendChild(toast);

  const closeBtn = toast.querySelector(".toast-close");
  let timeoutId;

  const removeToast = () => {
    clearTimeout(timeoutId);
    toast.classList.remove("toast-visible");
    toast.classList.add("toast-hiding");
    // Ждём завершения анимации исчезновения
    setTimeout(() => {
      if (toast.parentNode) {
        toast.remove();
      }
    }, FADE_DURATION);
  };

  closeBtn.addEventListener("click", removeToast);

  // Анимация появления и запуск точного таймера
  requestAnimationFrame(() => {
    toast.classList.add("toast-visible");
    timeoutId = setTimeout(removeToast, Math.max(0, duration - FADE_DURATION));
  });

  return toast;
}

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}