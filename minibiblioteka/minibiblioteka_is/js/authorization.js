import { showToast } from "./modals.js";

const loginForm = document.querySelector("#login-form");
const resetForm = document.querySelector("#reset-form");
const message = document.querySelector("#message");
const resetMessage = document.querySelector("#reset-message");
const submitButton = document.querySelector("#login-submit");
const resetButton = document.querySelector("#reset-submit");
const themeButton = document.querySelector("[data-theme-toggle]");

const SUN_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const MOON_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;

function applyTheme() {
  const theme = localStorage.getItem("theme") || "light";
  document.documentElement.dataset.theme = theme;
  const isDark = theme === "dark";
  themeButton.innerHTML = isDark ? SUN_ICON : MOON_ICON;
  themeButton.setAttribute("aria-label", isDark ? "Светлая тема" : "Тёмная тема");
}
applyTheme();
themeButton.addEventListener("click", () => {
  localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  applyTheme();
});

// Переключение вкладок
document.querySelector("#show-reset-btn").addEventListener("click", () => {
  loginForm.style.display = "none";
  resetForm.style.display = "block";
  message.textContent = "";
});
document.querySelector("#show-login-btn").addEventListener("click", () => {
  resetForm.style.display = "none";
  loginForm.style.display = "block";
  resetMessage.textContent = "";
});

async function readResponse(response) {
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error(`Ошибка сервера: HTTP ${response.status}`); }
  if (!response.ok) throw new Error(data.error || `Ошибка сервера: HTTP ${response.status}`);
  return data;
}

// Вход
loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "";
  if (!loginForm.reportValidity()) return;

  const credentials = Object.fromEntries(new FormData(loginForm));
  submitButton.disabled = true;
  submitButton.textContent = "Проверяем данные…";

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials)
    });
    const result = await readResponse(response);
    location.href = result.user.role === "admin" ? "/admin_panel.html" : "/duty_admin.html";
  } catch (error) {
    message.textContent = error.message || "Не удалось выполнить вход.";
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Войти в систему";
  }
});

// Сброс пароля
resetForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  resetMessage.textContent = "";
  if (!resetForm.reportValidity()) return;

  const payload = Object.fromEntries(new FormData(resetForm));
  resetButton.disabled = true;
  resetButton.textContent = "Сбрасываем…";

  try {
    const response = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    await readResponse(response);
    showToast("Пароль успешно изменен!", "success");
    resetForm.style.display = "none";
    loginForm.style.display = "block";
    resetForm.reset();
  } catch (error) {
    resetMessage.textContent = error.message || "Не удалось сбросить пароль.";
  } finally {
    resetButton.disabled = false;
    resetButton.textContent = "Сбросить пароль";
  }
});