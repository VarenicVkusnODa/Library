import EasyMDE from "easymde";
import "easymde/dist/easymde.min.css";
import "@fortawesome/fontawesome-free/css/all.min.css";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { showToast } from "./modals.js";
import "../style/dbd.css";

const root = document.querySelector("#app");
const isAdmin = root.dataset.role === "admin";

const SUN_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const MOON_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
const FLASHLIGHT_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z"/><line x1="6" y1="6" x2="18" y2="6"/><line x1="12" y1="12" x2="12" y2="14"/></svg>`;
const TEMPLATE_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`;

const INSTRUCTION_TEMPLATE = `## Описание проблемы
Кратко опишите симптомы, код ошибки или ситуацию, при которой возникает инцидент.

## Диагностика
1. Проверьте статус службы:
\`\`\`bash
systemctl status <имя_службы>
\`\`\`
2. Изучите журналы логов на наличие ошибок:
\`\`\`bash
journalctl -u <имя_службы> -n 50 --no-pager
\`\`\`

## Решение
Пошаговый алгоритм устранения неисправности:
- **Шаг 1:** ...
- **Шаг 2:** ...

## Проверка работоспособности
Убедитесь, что сервис отвечает корректно и ошибки в логах больше не появляются.`;

const state = {
  user: null,
  cats: [],
  docs: [],
  users: [],
  selected: null,
  view: root.dataset.view || "library",
  query: "",
  categoryId: "",
  editing: null,
  showCategories: false,
  flashlight: localStorage.getItem("flashlight") === "true"
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

async function api(url, options = {}) {
  const res = await fetch("/api" + url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const isJson = (res.headers.get("content-type") || "").includes("json");
  const data = isJson ? await res.json() : null;
  if (!res.ok) throw Error(data?.error || "Ошибка запроса");
  return data;
}

const theme = () => {
  document.documentElement.dataset.theme = localStorage.getItem("theme") || "light";
};

async function refresh() {
  const [cats, docs] = await Promise.all([
    api("/categories"),
    api(`/instructions?q=${encodeURIComponent(state.query)}&categoryId=${state.categoryId}`)
  ]);
  state.cats = cats;
  state.docs = docs;
}

function header() {
  const activeView =
    state.view === "users" ? usersView() :
    state.view === "profile" ? profileView() :
    state.view === "editor" ? editorView() : libraryView();

  const isDark = document.documentElement.dataset.theme === "dark";
  const avatarHtml = state.user.avatar 
    ? `<img src="${state.user.avatar}" alt="avatar" class="avatar-img">` 
    : esc((state.user.login || "?")[0].toUpperCase());

  return `
    <aside class="sidebar">
      <a class="brand" href="${isAdmin ? "admin_panel.html" : "duty_admin.html"}">
        <span class="brand-mark"></span>
        <span><b>Мини-библиотека</b></span>
      </a>

      <p class="nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</p>
      <button class="nav ${state.view === "library" ? "active" : ""}" data-view="library">Каталог инструкций</button>

      ${isAdmin ? `
        <p class="nav-label">УПРАВЛЕНИЕ</p>
        <button class="nav ${state.view === "users" ? "active" : ""}" data-view="users">Пользователи</button>
        <button class="nav" id="backup">Резервная копия</button>
      ` : ""}

      <p class="nav-label">АККАУНТ</p>
      <button class="nav ${state.view === "profile" ? "active" : ""}" data-view="profile">Личный кабинет</button>

      <div class="sidebar-bottom">
        <div class="user-chip" style="cursor:pointer" data-view="profile">
          <span class="avatar">${avatarHtml}</span>
          <span>
            <b>${esc(state.user.full_name || state.user.login)}</b>
            <small>${isAdmin ? "Администратор" : "Дежурный администратор"}</small>
          </span>
        </div>
        <button class="nav" id="logout">Выйти из системы</button>
      </div>
    </aside>

    <main class="main">
      <div class="floating-controls">
        ${isDark ? `<button class="secondary theme-btn flashlight-btn ${state.flashlight ? "active" : ""}" id="flashlight-toggle" title="${state.flashlight ? "Выключить фонарик" : "Включить фонарик"}" aria-label="Фонарик">${FLASHLIGHT_ICON}</button>` : ""}
        <button class="secondary theme-btn floating-theme-btn" id="theme-toggle" aria-label="${isDark ? "Светлая тема" : "Тёмная тема"}">${isDark ? SUN_ICON : MOON_ICON}</button>
      </div>
      <section class="content">${activeView}</section>
    </main>
  `;
}

function profileView() {
  return `
    <div class="profile-wrap">
      <div class="page-heading">
        <div>
          <p class="eyebrow">ЛИЧНЫЙ КАБИНЕТ</p>
          <h1>Настройки профиля</h1>
        </div>
      </div>

      <div class="profile-grid">
        <div class="profile-card">
          <div class="profile-section">
            <h3>Аватарка</h3>
            <div class="avatar-row">
              <div class="avatar large">
                ${state.user.avatar ? `<img src="${state.user.avatar}" class="avatar-img">` : esc((state.user.login || "?")[0].toUpperCase())}
              </div>
              <div class="avatar-actions">
                <div class="avatar-btns">
                  <input type="file" id="avatar-upload" accept="image/*" style="display:none">
                  <button class="secondary" onclick="document.getElementById('avatar-upload').click()">Загрузить фото</button>
                  ${state.user.avatar ? '<button class="text-btn danger" id="avatar-remove">Удалить</button>' : ''}
                </div>
                <span class="muted avatar-hint">PNG, JPG или WebP до 5 МБ</span>
              </div>
            </div>
          </div>

          <div class="profile-section border-top">
            <h3>Смена пароля</h3>
            <form id="change-password-form" class="profile-form">
              <label>Текущий пароль
                <input type="password" name="old_password" required>
              </label>
              <label>Новый пароль (минимум 10 символов)
                <input type="password" name="new_password" required minlength="10">
              </label>
              <p class="muted hint-text">Пароли хранятся в виде необратимого хеша. Если забудете — потребуется сброс.</p>
              <button class="primary" type="submit">Сменить пароль</button>
            </form>
          </div>
        </div>

        <div class="profile-side">
          <div class="profile-card">
            <div class="profile-section">
              <h3>Данные профиля</h3>
              <div class="info-list">
                <div class="info-row"><span>Логин</span> <b>${esc(state.user.login)}</b></div>
                <div class="info-row"><span>ФИО</span> <b>${esc(state.user.full_name || "Не указано")}</b></div>
                <div class="info-row"><span>Роль</span> <span class="role-badge">${state.user.role === "admin" ? "Администратор" : "Дежурный администратор"}</span></div>
              </div>
            </div>
          </div>

          <div class="profile-danger-row">
            <button class="secondary danger" id="delete-self">Удалить мой аккаунт навсегда</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function libraryView() {
  const categoryOptions = state.cats.map(c => `<option value="${c.id}" ${String(c.id) === String(state.categoryId) ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  const docsList = state.docs.length ? state.docs.map(d => `
    <button class="doc-card ${state.selected?.id === d.id ? "chosen" : ""}" data-open="${d.id}">
      <span class="doc-icon">▤</span>
      <span class="doc-info">
        <b>${esc(d.title)}</b>
        <span>${esc(d.category_name)}</span>
        <small>Обновлено: ${new Date(d.updated_at + "Z").toLocaleDateString("ru-RU")}</small>
      </span>
      <span>›</span>
    </button>
  `).join("") : `<div class="empty"><b>Инструкции не найдены</b></div>`;

  const renderedMarkdown = state.selected 
    ? DOMPurify.sanitize(marked.parse(state.selected.content || "")) 
    : "";

  const readerContent = state.selected ? `
    <div class="reader-head">
      <span class="category-tag">${esc(state.selected.category_name)}</span>
      ${isAdmin ? `<div><button class="text-btn" id="edit-doc">Изменить</button><button class="text-btn danger" id="delete-doc">Удалить</button></div>` : ""}
    </div>
    <h2>${esc(state.selected.title)}</h2>
    <p class="meta">Автор: ${esc(state.selected.author)}</p>
    <article class="instruction-text markdown-body">${renderedMarkdown}</article>
    <div class="reader-footer"><button class="secondary" id="copy-doc">Копировать текст</button></div>
  ` : `<div class="reader-placeholder"><div class="placeholder-icon">▤</div><h3>Выберите инструкцию</h3></div>`;

  const categoriesModal = state.showCategories ? `
  <div class="modal-backdrop">
    <div class="modal">
      <div class="modal-head"><h3>Категории</h3> <button class="modal-close" data-close-cats>✕</button></div>
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          <input class="cat-name" id="new-category-input" placeholder="Новая категория..." maxlength="100">
          <button class="primary" id="new-category">Добавить</button>
        </div>
        <div class="cat-list">
          ${state.cats.map(c => `
            <div class="cat-row">
              <input class="cat-name" data-cat-id="${c.id}" value="${esc(c.name)}" maxlength="100">
              <span class="muted cat-count">${c.instruction_count} инстр.</span>
              <button class="secondary" data-save-cat="${c.id}">Сохранить</button>
              <button class="text-btn danger" data-del-cat="${c.id}" ${c.instruction_count > 0 ? "disabled" : ""}>Удалить</button>
            </div>
          `).join("") || '<p class="muted">Категорий пока нет</p>'}
        </div>
      </div>
    </div>` : "";

  return `
    <div class="page-heading">
      <div><p class="eyebrow">БАЗА ЗНАНИЙ</p><h1>Каталог инструкций</h1></div>
    </div>
    <div class="toolbar">
      <div class="search-box">
        <svg class="search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="search" placeholder="Поиск..." value="${esc(state.query)}">
        ${state.query ? '<button type="button" class="search-clear" id="clear-search" aria-label="Очистить">✕</button>' : ""}
      </div>
      <select id="category"><option value="">Все категории</option>${categoryOptions}</select>
      ${isAdmin ? '<button class="secondary" id="manage-categories">Категории</button>' : ""}
      ${isAdmin ? '<button class="primary" id="new-doc">Новая инструкция</button>' : ""}
    </div>
    <div class="layout">
      <section class="doc-list"><div class="section-top"><b>Инструкции</b><span class="muted">${state.docs.length}</span></div>${docsList}</section>
      <section class="reader">${readerContent}</section>
    </div>
    ${categoriesModal}
  `;
}

function usersView() {
  const userRows = state.users.map(u => `
    <tr>
      <td>${esc(u.full_name || "—")}</td>
      <td>${esc(u.login)}</td>
      <td class="user-actions">
        <select data-role-select="${u.id}" ${u.id === state.user.id ? "disabled" : ""}>
          <option value="admin" ${u.role === "admin" ? "selected" : ""}>Администратор</option>
          <option value="duty_admin" ${u.role === "duty_admin" ? "selected" : ""}>Дежурный администратор</option>
        </select>
        <button class="text-btn danger" data-delete-user="${u.id}" ${u.id === state.user.id ? "disabled" : ""}>Удалить</button>
      </td>
    </tr>`).join("");

  return `
    <div class="page-heading"><div><p class="eyebrow">УПРАВЛЕНИЕ</p><h1>Пользователи</h1></div></div>
    <form class="user-create" id="create-user">
      <h3>Создать учетную запись</h3>
      <div class="form-grid">
        <label>Логин<input name="login" required minlength="3" maxlength="50"></label>
        <label>ФИО<input name="full_name" maxlength="50"></label>
        <label>Пароль<input name="password" type="password" required minlength="10" maxlength="100"></label>
        <label>Роль<select name="role"><option value="duty_admin">Дежурный администратор</option><option value="admin">Администратор</option></select></label>
      </div>
      <button class="primary">Создать</button>
    </form>
    
    <div class="table-wrap">
      <table class="users-table">
        <thead>
          <tr>
            <th>ФИО</th>
            <th>Логин</th>
            <th>Роль</th>
          </tr>
        </thead>
        <tbody>
          ${userRows}
        </tbody>
      </table>
    </div>
  `;
}

function editorView() {
  const e = state.editing || { title: "", content: "", category_id: state.cats[0]?.id || "" };
  const categoryOptions = state.cats.map(c => `<option value="${c.id}" ${String(c.id) === String(e.category_id) ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  return `
    <div class="editor-wrap">
      <div class="page-heading">
        <div>
          <p class="eyebrow">УПРАВЛЕНИЕ</p>
          <h1>${e.id ? "Редактирование инструкции" : "Новая инструкция"}</h1>
        </div>
        <button class="secondary" id="cancel-edit">← Назад</button>
      </div>
      <form class="editor" id="save-doc">
        <div class="editor-top-grid">
          <label>Название
            <input name="title" required maxlength="200" value="${esc(e.title)}">
          </label>
          <label>Категория
            <select name="category_id" required>${categoryOptions}</select>
          </label>
        </div>
        <div class="editor-field">
          <div class="editor-toolbar-top">
            <button type="button" class="template-pill-btn" id="insert-template">
              ${TEMPLATE_ICON}
              <span>Вставить шаблон</span>
            </button>
          </div>
          <textarea name="content" rows="18" required>${esc(e.content)}</textarea>
        </div>
        <div class="form-actions">
          <button class="secondary" type="button" id="cancel-edit">Отмена</button>
          <button class="primary">Сохранить инструкцию</button>
        </div>
      </form>
    </div>
  `;
}

function render() {
  root.innerHTML = header();
  bind();
}

function bind() {
  let mdeInstance = null;
  const contentTextarea = root.querySelector('#save-doc textarea[name="content"]');

  if (state.view === "editor" && contentTextarea) {
    contentTextarea.removeAttribute("required");

    mdeInstance = new EasyMDE({
      element: contentTextarea,
      spellChecker: false,
      autoDownloadFontAwesome: false,
      autofocus: true,
      status: ["lines", "words"],
      placeholder: "Введите текст инструкции в формате Markdown...",
      toolbar: [
        "bold", "italic", "heading", "|",
        "code", "quote", "unordered-list", "ordered-list", "|",
        "link", "table", "|",
        "preview", "side-by-side", "fullscreen"
      ]
    });

    const draftKey = state.editing?.id ? `draft_doc_${state.editing.id}` : "draft_doc_new";
    const savedDraft = localStorage.getItem(draftKey);

    if (savedDraft && !state.editing?.content) {
      mdeInstance.value(savedDraft);
      showToast("Восстановлен несохранённый черновик", "info");
    }

    mdeInstance.codemirror.on("change", () => {
      localStorage.setItem(draftKey, mdeInstance.value());
    });

    root.querySelector("#insert-template")?.addEventListener("click", () => {
      const current = mdeInstance.value();
      if (current.trim() && !confirm("Вставить типовой шаблон в конец текущего текста?")) {
        return;
      }
      const nextValue = current.trim() ? `${current.trim()}

${INSTRUCTION_TEMPLATE}` : INSTRUCTION_TEMPLATE;
      mdeInstance.value(nextValue);
      mdeInstance.codemirror.focus();
      showToast("Шаблон добавлен", "info");
    });
  }

  root.querySelector(".brand")?.addEventListener("click", (e) => {
    e.preventDefault();
    state.view = "library";
    state.selected = null;
    render();
  });

  root.querySelectorAll("[data-view]").forEach(btn => {
    btn.onclick = async () => {
      state.view = btn.dataset.view;
      if (state.view === "users") state.users = await api("/users");
      render();
    };
  });

  root.querySelector("#logout")?.addEventListener("click", async () => {
    await api("/auth/logout", { method: "POST" });
    location.href = "/";
  });

  root.querySelector("#theme-toggle")?.addEventListener("click", () => {
    localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    theme(); render();
  });

  root.querySelector("#flashlight-toggle")?.addEventListener("click", () => {
    state.flashlight = !state.flashlight;
    localStorage.setItem("flashlight", String(state.flashlight));
    document.body.classList.toggle("flashlight-on", state.flashlight);
    showToast(state.flashlight ? "Фонарик включён" : "Фонарик выключен", "info");
    render();
  });

  // БЭКАП
  root.querySelector("#backup")?.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/backup", { method: "POST", credentials: "include" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при скачивании");
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "library-backup.sqlite";
      a.click();
      showToast("Бэкап загружен", "success");
    } catch (err) {
      showToast(err.message || "Не удалось скачать бэкап", "error");
    }
  });

  // ЛОГИКА ПРОФИЛЯ
  if (state.view === "profile") {
    root.querySelector("#avatar-upload")?.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          await api("/users/me/avatar", { method: "PUT", body: JSON.stringify({ avatar: ev.target.result }) });
          const authData = await api("/auth/me");
          state.user = authData.user;
          showToast("Аватарка обновлена", "success");
          render();
        } catch (err) { showToast(err.message, "error"); }
      };
      reader.readAsDataURL(file);
    });

    root.querySelector("#avatar-remove")?.addEventListener("click", async () => {
      try {
        await api("/users/me/avatar", { method: "PUT", body: JSON.stringify({ avatar: null }) });
        const authData = await api("/auth/me");
        state.user = authData.user;
        showToast("Аватарка удалена", "success");
        render();
      } catch (err) { showToast(err.message, "error"); }
    });

    root.querySelector("#change-password-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(e.currentTarget));
      try {
        await api("/users/me/password", { method: "PUT", body: JSON.stringify(payload) });
        showToast("Пароль успешно изменен", "success");
        e.target.reset();
      } catch (err) { showToast(err.message, "error"); }
    });

    root.querySelector("#delete-self")?.addEventListener("click", async () => {
      if (!confirm("Вы уверены? Это действие удалит ваш аккаунт навсегда.")) return;
      try {
        await api("/users/me", { method: "DELETE" });
        showToast("Аккаунт удален", "success");
        setTimeout(() => location.href = "/", 1000);
      } catch (err) { showToast(err.message, "error"); }
    });
  }

  root.querySelector("#search")?.addEventListener("input", async (e) => {
    state.query = e.target.value; await refresh(); render();
    const el = root.querySelector("#search"); el?.focus(); el?.setSelectionRange(state.query.length, state.query.length);
  });

  root.querySelector("#clear-search")?.addEventListener("click", async () => {
    state.query = "";
    await refresh();
    render();
    root.querySelector("#search")?.focus();
  });

  root.querySelector("#category")?.addEventListener("change", async (e) => { state.categoryId = e.target.value; await refresh(); render(); });

  root.querySelectorAll("[data-open]").forEach(btn => {
    btn.onclick = async () => { state.selected = await api(`/instructions/${btn.dataset.open}`); render(); };
  });

  root.querySelector("#new-doc")?.addEventListener("click", () => { state.editing = { title: "", content: "", category_id: state.cats[0]?.id || "" }; state.view = "editor"; render(); });
  
  root.querySelector("#new-category")?.addEventListener("click", async () => {
    const name = root.querySelector("#new-category-input")?.value; if (!name?.trim()) return;
    try { await api("/categories", { method: "POST", body: JSON.stringify({ name }) }); await refresh(); showToast("Категория создана", "success"); } catch (err) { showToast(err.message, "error"); }
    render();
  });

  root.querySelector("#new-category-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      root.querySelector("#new-category")?.click();
    }
  });

  root.querySelector("#edit-doc")?.addEventListener("click", () => { state.editing = { ...state.selected }; state.view = "editor"; render(); });
  
  root.querySelector("#delete-doc")?.addEventListener("click", async () => {
    if (!confirm("Удалить?")) return;
    try { await api(`/instructions/${state.selected.id}`, { method: "DELETE" }); state.selected = null; await refresh(); showToast("Удалено", "success"); } catch (err) { showToast(err.message, "error"); }
    render();
  });
  
  root.querySelector("#copy-doc")?.addEventListener("click", async () => { await navigator.clipboard.writeText(state.selected.content); showToast("Скопировано", "success"); });

  root.querySelectorAll("#cancel-edit").forEach(btn => {
    btn.onclick = () => {
      const currentContent = mdeInstance ? mdeInstance.value() : "";
      const initialContent = state.editing?.content || "";
      if (currentContent.trim() !== initialContent.trim()) {
        if (!confirm("У вас есть несохранённые изменения. Точно выйти?")) return;
      }
      state.view = "library";
      state.editing = null;
      render();
    };
  });

  root.querySelector("#save-doc")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const form = Object.fromEntries(new FormData(e.currentTarget));
      form.category_id = Number(form.category_id);

      if (mdeInstance) {
        form.content = mdeInstance.value();
      }

      if (!form.content || !form.content.trim()) {
        showToast("Текст инструкции не может быть пустым", "error");
        return;
      }

      const draftKey = state.editing?.id ? `draft_doc_${state.editing.id}` : "draft_doc_new";

      if (state.editing.id) await api(`/instructions/${state.editing.id}`, { method: "PUT", body: JSON.stringify(form) });
      else await api("/instructions", { method: "POST", body: JSON.stringify(form) });

      localStorage.removeItem(draftKey);
      state.view = "library";
      state.editing = null;
      await refresh();
      showToast("Сохранено", "success");
    } catch (err) { showToast(err.message, "error"); }
    render();
  });

  root.querySelector("#create-user")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await api("/users", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))) }); state.users = await api("/users"); showToast("Пользователь создан", "success"); } catch (err) { showToast(err.message, "error"); }
    render();
  });
  
  root.querySelectorAll("[data-role-select]").forEach(select => {
    select.onchange = async () => {
      try { await api(`/users/${select.dataset.roleSelect}/role`, { method: "PUT", body: JSON.stringify({ role: select.value }) }); state.users = await api("/users"); showToast("Роль обновлена", "success"); } catch (err) { showToast(err.message, "error"); }
      render();
    };
  });
  
  root.querySelectorAll("[data-delete-user]").forEach(btn => {
    btn.onclick = async () => {
      const target = state.users.find(x => x.id === Number(btn.dataset.deleteUser));
      if (!confirm(`Удалить ${target.login}?`)) return;
      try { await api(`/users/${target.id}`, { method: "DELETE" }); state.users = await api("/users"); showToast("Пользователь удален", "success"); } catch (err) { showToast(err.message, "error"); }
      render();
    };
  });

  root.querySelector("#manage-categories")?.addEventListener("click", () => { state.showCategories = true; render(); });
  root.querySelectorAll("[data-close-cats]").forEach(el => el.addEventListener("click", () => { state.showCategories = false; render(); }));
  
  // КАТЕГОРИИ
  root.querySelectorAll("[data-save-cat]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.saveCat); 
      const input = root.querySelector(`.cat-name[data-cat-id="${id}"]`);
      const cat = state.cats.find(c => c.id === id);
      
      if (!input.value.trim()) {
        showToast("Название не может быть пустым", "error");
        return;
      }
      
      if (cat && input.value.trim() === cat.name) {
        showToast("Название не изменилось", "error");
        return;
      }

      try { 
        await api(`/categories/${id}`, { method: "PUT", body: JSON.stringify({ name: input.value.trim() }) }); 
        await refresh(); 
        showToast("Сохранения применились", "success"); 
      } catch (err) { 
        showToast(err.message, "error"); 
      }
      render();
    });
  });
  
  root.querySelectorAll("[data-del-cat]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.delCat; const cat = state.cats.find(c => c.id === Number(id));
      if (!confirm(`Удалить "${cat.name}"?`)) return;
      try { await api(`/categories/${id}`, { method: "DELETE" }); if (String(state.categoryId) === String(id)) state.categoryId = ""; await refresh(); showToast("Категория удалена", "success"); } catch (err) { showToast(err.message, "error"); }
      render();
    });
  });
}

(async () => {
  theme();
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches && !document.querySelector(".cursor-dot")) {
    document.body.classList.add("custom-cursor-active");
    if (state.flashlight) document.body.classList.add("flashlight-on");

    const dot = document.createElement("div");
    dot.className = "cursor-dot";
    const ring = document.createElement("div");
    ring.className = "cursor-ring";
    const overlay = document.createElement("div");
    overlay.className = "flashlight-overlay";

    document.body.append(dot, ring, overlay);

    let mouseX = window.innerWidth / 2;
    let mouseY = window.innerHeight / 2;
    let ringX = mouseX;
    let ringY = mouseY;

    document.addEventListener("mousemove", (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      dot.style.left = `${mouseX}px`;
      dot.style.top = `${mouseY}px`;
      overlay.style.setProperty("--mx", `${mouseX}px`);
      overlay.style.setProperty("--my", `${mouseY}px`);

      const isInteractive = e.target.closest("button, a, select, label, [role='button'], .doc-card");
      ring.classList.toggle("is-hover", Boolean(isInteractive));
    });

    let lightRadius = Number(localStorage.getItem("flashlightRadius")) || 210;
    overlay.style.setProperty("--light-radius", `${lightRadius}px`);

    document.addEventListener("wheel", (e) => {
      const isDark = document.documentElement.dataset.theme === "dark";
      if (!isDark || !state.flashlight || !e.shiftKey) return;

      e.preventDefault();
      const step = e.deltaY < 0 ? 25 : -25;
      lightRadius = Math.min(550, Math.max(90, lightRadius + step));

      overlay.style.setProperty("--light-radius", `${lightRadius}px`);
      localStorage.setItem("flashlightRadius", String(lightRadius));
    }, { passive: false });

    const animateRing = () => {
      ringX += (mouseX - ringX) * 0.35;
      ringY += (mouseY - ringY) * 0.35;
      ring.style.left = `${ringX}px`;
      ring.style.top = `${ringY}px`;
      requestAnimationFrame(animateRing);
    };
    animateRing();
  }
  try {
    const authData = await api("/auth/me");
    state.user = authData.user;
    const expectedRole = isAdmin ? "admin" : "duty_admin";
    if (state.user.role !== expectedRole) { location.href = state.user.role === "admin" ? "/admin_panel.html" : "/duty_admin.html"; return; }
    await refresh();
    if (state.view === "users") state.users = await api("/users");
    render();
  } catch {
    location.href = "/";
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.showCategories) {
      state.showCategories = false;
      render();
    }
  });
})();
