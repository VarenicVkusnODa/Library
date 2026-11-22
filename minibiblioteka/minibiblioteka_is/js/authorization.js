import { showToast } from "./modals.js";
import "../style/dbd.css";

const loginForm = document.querySelector("#login-form");
const resetForm = document.querySelector("#reset-form");
const loginMessage = document.querySelector("#message");
const resetMessage = document.querySelector("#reset-message");
const loginSubmitBtn = document.querySelector("#login-submit");
const resetSubmitBtn = document.querySelector("#reset-submit");
const themeToggleBtn = document.querySelector("[data-theme-toggle]");

const ICONS = {
  sun: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`
};

function syncTheme() {
  const currentTheme = localStorage.getItem("theme") || "light";
  const isDark = currentTheme === "dark";

  document.documentElement.dataset.theme = currentTheme;
  if (themeToggleBtn) {
    themeToggleBtn.innerHTML = isDark ? ICONS.sun : ICONS.moon;
    themeToggleBtn.setAttribute("aria-label", isDark ? "Светлая тема" : "Тёмная тема");
  }
}

function initCustomCursor() {
  const isDesktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (!isDesktop || document.querySelector(".cursor-dot")) return;

  document.body.classList.add("custom-cursor-active");

  const dot = document.createElement("div");
  dot.className = "cursor-dot";

  const ring = document.createElement("div");
  ring.className = "cursor-ring";

  document.body.append(dot, ring);

  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let ringX = mouseX;
  let ringY = mouseY;

  document.addEventListener("mousemove", (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    dot.style.left = `${mouseX}px`;
    dot.style.top = `${mouseY}px`;

    const isInteractive = Boolean(e.target.closest("button, a, select, label, [role='button']"));
    ring.classList.toggle("is-hover", isInteractive);
  });

  const animateRing = () => {
    ringX += (mouseX - ringX) * 0.35;
    ringY += (mouseY - ringY) * 0.35;
    ring.style.left = `${ringX}px`;
    ring.style.top = `${ringY}px`;
    requestAnimationFrame(animateRing);
  };
  animateRing();
}

function switchAuthView(view) {
  const isReset = view === "reset";
  loginForm.style.display = isReset ? "none" : "block";
  resetForm.style.display = isReset ? "block" : "none";
  loginMessage.textContent = "";
  resetMessage.textContent = "";
}

async function postJson(url, payload, withCredentials = false) {
  const response = await fetch(url, {
    method: "POST",
    credentials: withCredentials ? "include" : "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || `Ошибка сервера: HTTP ${response.status}`);
  }
  return body;
}

syncTheme();
initCustomCursor();

themeToggleBtn?.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", nextTheme);
  syncTheme();
});

document.querySelector("#show-reset-btn")?.addEventListener("click", () => switchAuthView("reset"));
document.querySelector("#show-login-btn")?.addEventListener("click", () => switchAuthView("login"));

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  if (!loginForm.reportValidity()) return;

  const credentials = Object.fromEntries(new FormData(loginForm));
  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = "Проверяем данные…";

  try {
    const auth = await postJson("/api/auth/login", credentials, true);
    location.href = auth.user.role === "admin" ? "/admin_panel.html" : "/duty_admin.html";
  } catch (err) {
    loginMessage.textContent = err.message || "Не удалось выполнить вход.";
  } finally {
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = "Войти в систему";
  }
});

resetForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  resetMessage.textContent = "";
  if (!resetForm.reportValidity()) return;

  const resetPayload = Object.fromEntries(new FormData(resetForm));
  resetSubmitBtn.disabled = true;
  resetSubmitBtn.textContent = "Сбрасываем…";

  try {
    await postJson("/api/auth/reset-password", resetPayload);
    showToast("Пароль успешно изменен!", "success");
    resetForm.reset();
    switchAuthView("login");
  } catch (err) {
    resetMessage.textContent = err.message || "Не удалось сбросить пароль.";
  } finally {
    resetSubmitBtn.disabled = false;
    resetSubmitBtn.textContent = "Сбросить пароль";
  }
});