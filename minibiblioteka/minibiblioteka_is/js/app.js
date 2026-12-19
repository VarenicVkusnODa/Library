import EasyMDE from "easymde";
import "@fortawesome/fontawesome-free/css/all.min.css";
import "easymde/dist/easymde.min.css";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  showToast,
  showConfirm,
  showPasswordChangeDialog,
  showPasswordResultDialog,
} from "./modals.js";
import "../style/cursor.css";

const root = document.querySelector("#app");
const isAdmin = root.dataset.role === "admin";

const ICONS = {
  sun: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  search: `<svg class="search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
};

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
  categories: [],
  docs: [],
  users: [],
  selectedDoc: null,
  view: root.dataset.view || "library",
  query: "",
  categoryId: "",
  editingDoc: null,
  showCategoriesModal: false,
};

let mdeInstance = null;
let searchTimer = null;

const escapeHtml = (str) =>
  String(str ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));

const renderAvatar = (avatar, login, alt) => {
  const isSafeImage =
    typeof avatar === "string" &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar);

  if (isSafeImage) {
    return `<img src="${escapeHtml(avatar)}" alt="${escapeHtml(alt)}" class="avatar-img">`;
  }

  return escapeHtml((login || "?")[0].toUpperCase());
};

async function api(url, options = {}) {
  const res = await fetch(`/api${url}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  const isJson = res.headers.get("content-type")?.includes("json");
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    throw new Error(data?.error || "Ошибка запроса");
  }
  return data;
}

function applyTheme() {
  document.documentElement.dataset.theme =
    localStorage.getItem("theme") || "light";
}

async function loadLibraryData() {
  const params = new URLSearchParams({
    q: state.query,
    categoryId: state.categoryId,
  });
  const [categories, docs] = await Promise.all([
    api("/categories"),
    api(`/instructions?${params}`),
  ]);
  state.categories = categories;
  state.docs = docs;
}

// ШАБЛОНЫ ПРЕДСТАВЛЕНИЙ

function renderLayout() {
  const views = {
    users: renderUsersView,
    profile: renderProfileView,
    editor: renderEditorView,
    library: renderLibraryView,
  };

  const activeContent = (views[state.view] || renderLibraryView)();
  const isDark = document.documentElement.dataset.theme === "dark";
  const avatarHtml = renderAvatar(state.user.avatar, state.user.login, "Аватар пользователя");

  return `
    <aside class="sidebar">
      <a class="brand" href="${isAdmin ? "admin_panel.html" : "duty_admin.html"}">
        <span class="brand-mark"></span>
        <span><b>Мини-библиотека</b></span>
      </a>

      <p class="nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</p>
      <button class="nav ${state.view === "library" ? "active" : ""}" data-view="library">Каталог инструкций</button>

      ${
        isAdmin
          ? `
        <p class="nav-label">УПРАВЛЕНИЕ</p>
        <button class="nav ${state.view === "users" ? "active" : ""}" data-view="users">Пользователи</button>
      `
          : ""
      }

      <p class="nav-label">АККАУНТ</p>
      <button class="nav ${state.view === "profile" ? "active" : ""}" data-view="profile">Личный кабинет</button>

      <div class="sidebar-bottom">
        <div class="user-chip" style="cursor:pointer" data-view="profile">
          <span class="avatar">${avatarHtml}</span>
          <span>
            <b>${escapeHtml(state.user.full_name || state.user.login)}</b>
            <small>${isAdmin ? "Администратор" : "Дежурный администратор"}</small>
          </span>
        </div>
        <button class="nav" id="logout">Выйти из системы</button>
      </div>
    </aside>

    <main class="main">
      <div class="floating-controls">
        <button class="secondary theme-btn floating-theme-btn" id="theme-toggle" aria-label="${isDark ? "Светлая тема" : "Тёмная тема"}">
          ${isDark ? ICONS.sun : ICONS.moon}
        </button>
      </div>
      <section class="content">${activeContent}</section>
    </main>
  `;
}

function renderProfileView() {
  const avatarHtml = renderAvatar(state.user.avatar, state.user.login, "Аватар пользователя");
  const roleLabel =
    state.user.role === "admin" ? "Администратор" : "Дежурный администратор";
  const roleDescription =
    state.user.role === "admin"
      ? "Полный доступ к управлению пользователями, инструкциями и настройками системы."
      : "Рабочий доступ к каталогу инструкций и функциям дежурного администратора.";

  return `
    <div class="profile-wrap">
      <div class="page-heading"><div><h1>Личный кабинет</h1></div></div>

      <section class="profile-hero">
        <div class="profile-hero-avatar avatar large">${avatarHtml}</div>
        <div class="profile-hero-copy">
          <p class="profile-kicker">УЧЁТНАЯ ЗАПИСЬ</p>
          <h2>${escapeHtml(state.user.full_name || state.user.login)}</h2>
          <span class="role-badge profile-role">${roleLabel}</span>
        </div>
      </section>

      <div class="profile-grid">
        <div class="profile-card">
          <div class="profile-card-heading">
            <p class="profile-kicker">ВНЕШНИЙ ВИД</p>
            <h3>Фотография профиля</h3>
          </div>
          <div class="avatar-row">
            <div class="avatar large profile-edit-avatar">${avatarHtml}</div>
            <div class="avatar-actions">
              <div class="avatar-btns">
                <input type="file" id="avatar-upload" accept="image/png,image/jpeg,image/webp" hidden>
                <button type="button" class="secondary" id="avatar-trigger">Загрузить фото</button>
                ${state.user.avatar ? '<button type="button" class="text-btn danger" id="avatar-remove">Удалить</button>' : ""}
              </div>
              <span class="muted avatar-hint">PNG, JPG, WebP</span>
            </div>
          </div>
        </div>

        <div class="profile-card">
          <div class="profile-card-heading">
            <p class="profile-kicker">ИНФОРМАЦИЯ</p>
            <h3>Данные учётной записи</h3>
          </div>
          <div class="info-list">
            <div class="info-row"><span>Логин</span><b>${escapeHtml(state.user.login)}</b></div>
            <div class="info-row"><span>ФИО</span><b>${escapeHtml(state.user.full_name || "Не указано")}</b></div>
            <div class="info-row"><span>Уровень доступа</span><span class="role-badge">${roleLabel}</span></div>
          </div>
        </div>

        <div class="profile-card profile-security-card">
          <div class="profile-card-heading">
            <p class="profile-kicker">БЕЗОПАСНОСТЬ</p>
            <h3>Права и доступ</h3>
          </div>
          <p class="profile-description">${roleDescription}</p>
        </div>
      </div>

      ${
        isAdmin
          ? `<div class="profile-danger-row">
              <button type="button" class="secondary danger" id="delete-self">Удалить мой аккаунт</button>
            </div>`
          : ""
      }
    </div>
  `;
}

function renderLibraryView() {
  const categoryOptions = state.categories
    .map(
      (c) =>
        `<option value="${c.id}" ${String(c.id) === String(state.categoryId) ? "selected" : ""}>${escapeHtml(c.name)}</option>`
    )
    .join("");

  const docsList = state.docs.length
    ? state.docs
        .map(
          (doc) => `
        <button class="doc-card ${state.selectedDoc?.id === doc.id ? "chosen" : ""}" data-open="${doc.id}">
          <span class="doc-icon">▤</span>
          <span class="doc-info"><b>${escapeHtml(doc.title)}</b></span>
          <span class="doc-arrow">›</span>
        </button>
      `
        )
        .join("")
    : `<div class="empty"><b>Инструкции не найдены</b></div>`;

  return `
    <div class="page-heading">
      <div><h1>Каталог инструкций</h1></div>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ICONS.search}
        <input id="search" placeholder="Поиск..." value="${escapeHtml(state.query)}">
        ${state.query ? '<button type="button" class="search-clear" id="clear-search" aria-label="Очистить">✕</button>' : ""}
      </div>
      <select id="category"><option value="">Все категории</option>${categoryOptions}</select>
      ${isAdmin ? '<button class="secondary" id="manage-categories">Категории</button>' : ""}
      ${isAdmin ? '<button class="primary" id="new-doc">Новая инструкция</button>' : ""}
    </div>

    <div class="layout">
      <section class="doc-list">
        <div class="section-top"><b>Инструкции</b><span class="muted">${state.docs.length}</span></div>
        ${docsList}
      </section>
      <section class="reader">${renderReader()}</section>
    </div>

    ${state.showCategoriesModal ? renderCategoriesModal() : ""}
  `;
}

function renderReader() {
  const doc = state.selectedDoc;
  if (!doc) {
    return `<div class="reader-placeholder"><div class="placeholder-icon">▤</div><h3>Выберите инструкцию</h3></div>`;
  }

  const updatedDate = doc.updated_at
    ? new Date(`${doc.updated_at.replace(" ", "T")}Z`).toLocaleDateString("ru-RU")
    : "";

  const metaInfo = [
    `Автор: ${escapeHtml(doc.author)}`,
    updatedDate && `Обновлено ${updatedDate}`,
  ]
    .filter(Boolean)
    .join(" • ");

  const safeHtml = DOMPurify.sanitize(marked.parse(doc.content || ""));

  return `
    <div class="reader-head">
      <span class="category-tag">${escapeHtml(doc.category_name)}</span>
      ${
        isAdmin
          ? `
        <div class="reader-actions">
          <button type="button" class="icon-action-btn" id="edit-doc" title="Редактировать" aria-label="Редактировать">${ICONS.edit}</button>
          <button type="button" class="icon-action-btn danger" id="delete-doc" title="Удалить" aria-label="Удалить">${ICONS.trash}</button>
        </div>
      `
          : ""
      }
    </div>
    <h2>${escapeHtml(doc.title)}</h2>
    <p class="meta">${metaInfo}</p>
    <article class="instruction-text markdown-body">${safeHtml}</article>
  `;
}

function renderCategoriesModal() {
  const listHtml = state.categories.length
    ? state.categories
        .map(
          (c) => `
        <div class="cat-row">
          <input class="cat-name" data-cat-id="${c.id}" value="${escapeHtml(c.name)}" maxlength="100">
          <span class="muted cat-count">${c.instruction_count} инстр.</span>
          <button class="secondary" data-save-cat="${c.id}">Сохранить</button>
          <button class="text-btn danger" data-del-cat="${c.id}" ${c.instruction_count > 0 ? "disabled" : ""}>Удалить</button>
        </div>
      `
        )
        .join("")
    : '<p class="muted">Категорий пока нет</p>';

  return `
    <div class="modal-backdrop">
      <div class="modal">
        <div class="modal-head">
          <h3>Категории</h3>
          <button class="modal-close" data-close-cats>✕</button>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          <input class="cat-name" id="new-category-input" placeholder="Новая категория..." maxlength="100">
          <button class="primary" id="new-category">Добавить</button>
        </div>
        <div class="cat-list">${listHtml}</div>
      </div>
    </div>
  `;
}

function renderUsersView() {
  const rows = state.users
    .map((u) => {
      const isSelf = u.id === state.user.id;
      return `
      <tr>
        <td>${escapeHtml(u.full_name || "—")}</td>
        <td>${escapeHtml(u.login)}</td>
        <td class="user-actions">
          <select data-role-select="${u.id}" ${isSelf ? "disabled" : ""}>
            <option value="admin" ${u.role === "admin" ? "selected" : ""}>Администратор</option>
            <option value="duty_admin" ${u.role === "duty_admin" ? "selected" : ""}>Дежурный администратор</option>
          </select>
          <button class="text-btn" data-reset-password="${u.id}">Изменить пароль</button>
          <button class="icon-action-btn danger" data-delete-user="${u.id}" title="Удалить" aria-label="Удалить" ${isSelf ? "disabled" : ""}>${ICONS.trash}</button>
        </td>
      </tr>
    `;
    })
    .join("");

  return `
    <div class="page-heading users-heading">
      <div><h1>Пользователи</h1></div>
      <button type="button" class="secondary" id="backup">Резервная копия</button>
    </div>
    <form class="user-create" id="create-user">
      <h3>Создать учетную запись</h3>
      <div class="form-grid">
        <label>Логин<input name="login" required minlength="3" maxlength="50"></label>
        <label>ФИО<input name="full_name" maxlength="50"></label>
        <label>Пароль<input name="password" type="password" required minlength="10" maxlength="72"></label>
        <label>Роль
          <select name="role">
            <option value="duty_admin">Дежурный администратор</option>
            <option value="admin">Администратор</option>
          </select>
        </label>
      </div>
      <button class="primary">Создать</button>
    </form>

    <div class="table-wrap">
      <table class="users-table">
        <thead><tr><th>ФИО</th><th>Логин</th><th>Роль</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderEditorView() {
  const doc = state.editingDoc || {
    title: "",
    content: "",
    category_id: state.categories[0]?.id || "",
  };
  const categoryOptions = state.categories
    .map(
      (c) =>
        `<option value="${c.id}" ${String(c.id) === String(doc.category_id) ? "selected" : ""}>${escapeHtml(c.name)}</option>`
    )
    .join("");

  return `
    <div class="editor-wrap">
      <div class="page-heading">
        <div>
          <p class="eyebrow">УПРАВЛЕНИЕ</p>
          <h1>${doc.id ? "Редактирование инструкции" : "Новая инструкция"}</h1>
        </div>
        <button type="button" class="secondary" data-cancel-edit>←</button>
      </div>

      <form class="editor" id="save-doc">
        <div class="editor-top-grid">
          <label>Название
            <input name="title" required maxlength="200" value="${escapeHtml(doc.title)}">
          </label>
          <label>Категория
            <select name="category_id" required>${categoryOptions}</select>
          </label>
        </div>

        <div class="editor-field">
          <div class="editor-toolbar-top">
            <button type="button" class="template-pill-btn" id="insert-template">
              <span>Вставить шаблон</span>
            </button>
          </div>
          <textarea name="content" rows="18" required>${escapeHtml(doc.content)}</textarea>
        </div>

        <div class="form-actions">
          <button class="secondary" type="button" data-cancel-edit>Отмена</button>
          <button class="primary">Сохранить</button>
        </div>
      </form>
    </div>
  `;
}

// Обработчики интерфейса

function render() {
  mdeInstance = null;
  root.innerHTML = renderLayout();

  bindNavigation();
  bindCodeCopyButtons();
  initCustomSelects();

  if (state.view === "library") bindLibrary();
  if (state.view === "editor") bindEditor();
  if (state.view === "profile") bindProfile();
  if (state.view === "users") bindUsers();
}

function bindNavigation() {
  root.querySelector(".brand")?.addEventListener("click", (e) => {
    e.preventDefault();
    state.view = "library";
    state.selectedDoc = null;
    render();
  });

  root.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.view = btn.dataset.view;
      if (state.view === "users") {
        state.users = await api("/users");
      }
      render();
    });
  });

  root.querySelector("#logout")?.addEventListener("click", async () => {
    await api("/auth/logout", { method: "POST" });
    location.href = "/";
  });

  root.querySelector("#theme-toggle")?.addEventListener("click", (e) => {
    const isDark = document.documentElement.dataset.theme !== "dark";
    localStorage.setItem("theme", isDark ? "dark" : "light");
    applyTheme();
    e.currentTarget.innerHTML = isDark ? ICONS.sun : ICONS.moon;
    e.currentTarget.setAttribute(
      "aria-label",
      isDark ? "Светлая тема" : "Тёмная тема"
    );
  });
}

function bindLibrary() {
  root.querySelector("#search")?.addEventListener("input", (e) => {
    state.query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      await loadLibraryData();
      render();
      const input = root.querySelector("#search");
      input?.focus();
      input?.setSelectionRange(state.query.length, state.query.length);
    }, 250);
  });

  root.querySelector("#clear-search")?.addEventListener("click", async () => {
    state.query = "";
    await loadLibraryData();
    render();
    root.querySelector("#search")?.focus();
  });

  root.querySelector("#category")?.addEventListener("change", async (e) => {
    state.categoryId = e.target.value;
    await loadLibraryData();
    render();
  });

  root.querySelectorAll("[data-open]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.selectedDoc = await api(`/instructions/${btn.dataset.open}`);
      render();
    });
  });

  root.querySelector("#new-doc")?.addEventListener("click", () => {
    state.editingDoc = {
      title: "",
      content: "",
      category_id: state.categories[0]?.id || "",
    };
    state.view = "editor";
    render();
  });

  root.querySelector(".reader")?.addEventListener("click", async (e) => {
    if (e.target.closest("#edit-doc")) {
      if (!state.selectedDoc) return;
      state.editingDoc = { ...state.selectedDoc };
      state.view = "editor";
      render();
      return;
    }

    if (e.target.closest("#delete-doc")) {
      if (!state.selectedDoc) return;
      const ok = await showConfirm({
        title: "Удаление инструкции",
        message: `Удалить инструкцию «${state.selectedDoc.title}»? Это действие нельзя отменить.`,
        confirmText: "Удалить",
      });
      if (!ok) return;
      try {
        await api(`/instructions/${state.selectedDoc.id}`, { method: "DELETE" });
        state.selectedDoc = null;
        await loadLibraryData();
        showToast("Удалено", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    }
  });

  // Модалка категорий
  root.querySelector("#manage-categories")?.addEventListener("click", () => {
    state.showCategoriesModal = true;
    render();
  });

  root.querySelectorAll("[data-close-cats]").forEach((el) => {
    el.addEventListener("click", () => {
      state.showCategoriesModal = false;
      render();
    });
  });

  root.querySelector("#new-category")?.addEventListener("click", async () => {
    const name = root.querySelector("#new-category-input")?.value.trim();
    if (!name) return;
    try {
      await api("/categories", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      await loadLibraryData();
      showToast("Категория создана", "success");
      render();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  root.querySelector("#new-category-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      root.querySelector("#new-category")?.click();
    }
  });

  root.querySelectorAll("[data-save-cat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.saveCat);
      const input = root.querySelector(`.cat-name[data-cat-id="${id}"]`);
      const nextName = input.value.trim();
      const currentCat = state.categories.find((c) => c.id === id);

      if (!nextName) return showToast("Название не может быть пустым", "error");
      if (currentCat && nextName === currentCat.name)
        return showToast("Название не изменилось", "error");

      try {
        await api(`/categories/${id}`, {
          method: "PUT",
          body: JSON.stringify({ name: nextName }),
        });
        await loadLibraryData();
        showToast("Изменения сохранены", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  root.querySelectorAll("[data-del-cat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.delCat);
      const cat = state.categories.find((c) => c.id === id);
      const ok = await showConfirm({
        title: "Удаление категории",
        message: `Удалить категорию «${cat.name}»?`,
        confirmText: "Удалить",
      });
      if (!ok) return;

      try {
        await api(`/categories/${id}`, { method: "DELETE" });
        if (String(state.categoryId) === String(id)) state.categoryId = "";
        await loadLibraryData();
        showToast("Категория удалена", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

function bindEditor() {
  const textarea = root.querySelector('#save-doc textarea[name="content"]');
  if (textarea) {
    textarea.removeAttribute("required");
    mdeInstance = new EasyMDE({
      element: textarea,
      spellChecker: false,
      autoDownloadFontAwesome: false,
      autofocus: true,
      status: ["lines", "words"],
      placeholder: "Введите текст...",
      toolbar: [
        "bold",
        "italic",
        "heading",
        "|",
        "code",
        "quote",
        "unordered-list",
        "ordered-list",
        "|",
        "link",
        "table",
        "|",
        "preview",
        "side-by-side",
        "fullscreen",
      ],
    });

    const draftKey = state.editingDoc?.id
      ? `draft_doc_${state.editingDoc.id}`
      : "draft_doc_new";
    const savedDraft = localStorage.getItem(draftKey);

    if (savedDraft && !state.editingDoc?.content) {
      mdeInstance.value(savedDraft);
      showToast("Восстановлен несохранённый черновик", "info");
    }

    mdeInstance.codemirror.on("change", () => {
      localStorage.setItem(draftKey, mdeInstance.value());
    });
  }

  root.querySelector("#insert-template")?.addEventListener("click", async () => {
    if (!mdeInstance) return;
    const current = mdeInstance.value();
    if (current.trim()) {
      const ok = await showConfirm({
        title: "Вставка шаблона",
        message: "Вставить типовой шаблон в конец текущего текста?",
        confirmText: "Вставить",
        danger: false,
      });
      if (!ok) return;
    }

    mdeInstance.value(
      current.trim()
        ? `${current.trim()}

${INSTRUCTION_TEMPLATE}`
        : INSTRUCTION_TEMPLATE
    );
    mdeInstance.codemirror.focus();
    showToast("Шаблон добавлен", "info");
  });

  root.querySelectorAll("[data-cancel-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const current = mdeInstance ? mdeInstance.value() : "";
      const initial = state.editingDoc?.content || "";
      const draftKey = state.editingDoc?.id
        ? `draft_doc_${state.editingDoc.id}`
        : "draft_doc_new";

      if (current.trim() !== initial.trim()) {
        const ok = await showConfirm({
          title: "Несохранённые изменения",
          message: "У вас есть несохранённые изменения. Выйти без сохранения?",
          confirmText: "Выйти",
        });
        if (!ok) return;
      }

      localStorage.removeItem(draftKey);
      state.view = "library";
      state.editingDoc = null;
      render();
    });
  });

  root.querySelector("#save-doc")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    form.category_id = Number(form.category_id);
    if (mdeInstance) form.content = mdeInstance.value();

    if (!form.content?.trim()) {
      return showToast("Текст инструкции не может быть пустым", "error");
    }

    try {
      const docId = state.editingDoc?.id;
      const draftKey = docId ? `draft_doc_${docId}` : "draft_doc_new";

      if (docId) {
        await api(`/instructions/${docId}`, {
          method: "PUT",
          body: JSON.stringify(form),
        });
        state.selectedDoc = await api(`/instructions/${docId}`);
      } else {
        const created = await api("/instructions", {
          method: "POST",
          body: JSON.stringify(form),
        });
        if (created?.id) {
          state.selectedDoc = await api(`/instructions/${created.id}`);
        }
      }

      localStorage.removeItem(draftKey);
      state.view = "library";
      state.editingDoc = null;
      await loadLibraryData();
      showToast("Сохранено", "success");
      render();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

function bindProfile() {
  const fileInput = root.querySelector("#avatar-upload");
  root
    .querySelector("#avatar-trigger")
    ?.addEventListener("click", () => fileInput?.click());

  fileInput?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      showToast("Поддерживаются только PNG, JPG и WebP", "error");
      fileInput.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      showToast("Размер фотографии не должен превышать 2 МБ", "error");
      fileInput.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        await api("/users/me/avatar", {
          method: "PUT",
          body: JSON.stringify({ avatar: ev.target.result }),
        });
        state.user = (await api("/auth/me")).user;
        showToast("Аватарка обновлена", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    };
    reader.readAsDataURL(file);
  });

  root.querySelector("#avatar-remove")?.addEventListener("click", async () => {
    try {
      await api("/users/me/avatar", {
        method: "PUT",
        body: JSON.stringify({ avatar: null }),
      });
      state.user = (await api("/auth/me")).user;
      showToast("Аватарка удалена", "success");
      render();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  root.querySelector("#delete-self")?.addEventListener("click", async () => {
    if (!isAdmin) return;
    const ok = await showConfirm({
      title: "Удаление аккаунта",
      message: "Вы уверены? Это действие удалит ваш аккаунт навсегда.",
      confirmText: "Удалить аккаунт",
    });
    if (!ok) return;
    try {
      await api("/users/me", { method: "DELETE" });
      showToast("Аккаунт удален", "success");
      setTimeout(() => {
        location.href = "/";
      }, 1000);
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

function bindUsers() {
  root.querySelector("#backup")?.addEventListener("click", async () => {
    const button = root.querySelector("#backup");
    if (button) button.disabled = true;
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при создании резервной копии");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "library-backup.sqlite";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Резервная копия скачана", "success");
    } catch (err) {
      showToast(err.message || "Не удалось скачать резервную копию", "error");
    } finally {
      if (button) button.disabled = false;
    }
  });

  root.querySelectorAll("[data-reset-password]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = state.users.find(
        (u) => u.id === Number(btn.dataset.resetPassword)
      );
      if (!target) return;

      const credentials = await showPasswordChangeDialog({
        login: target.login,
      });
      if (!credentials) return;

      btn.disabled = true;
      try {
        const result = await api(`/users/${target.id}/password`, {
          method: "PUT",
          body: JSON.stringify({
            admin_password: credentials.adminPassword,
            new_password: credentials.newPassword,
          }),
        });

        showToast("Пароль успешно изменён. Старые сеансы отозваны.", "success");
        await showPasswordResultDialog({
          login: result.login,
          password: result.password,
        });

        if (result.must_login_again) {
          await api("/auth/logout", { method: "POST" }).catch(() => {});
          location.href = "/";
          return;
        }
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  root.querySelector("#create-user")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/users", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      state.users = await api("/users");
      showToast("Пользователь создан", "success");
      render();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  root.querySelectorAll("[data-role-select]").forEach((select) => {
    select.addEventListener("change", async () => {
      try {
        await api(`/users/${select.dataset.roleSelect}/role`, {
          method: "PUT",
          body: JSON.stringify({ role: select.value }),
        });
        state.users = await api("/users");
        showToast("Роль обновлена", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  root.querySelectorAll("[data-delete-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = state.users.find(
        (u) => u.id === Number(btn.dataset.deleteUser)
      );
      const ok = await showConfirm({
        title: "Удаление пользователя",
        message: `Удалить учётную запись пользователя «${target.login}»?`,
        confirmText: "Удалить",
      });
      if (!ok) return;
      try {
        await api(`/users/${target.id}`, { method: "DELETE" });
        state.users = await api("/users");
        showToast("Пользователь удален", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

function bindCodeCopyButtons() {
  root.querySelectorAll(".markdown-body pre").forEach((pre) => {
    if (pre.parentElement?.classList.contains("code-block-wrap")) return;

    const wrap = document.createElement("div");
    wrap.className = "code-block-wrap";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "code-copy-btn";
    btn.setAttribute("aria-label", "Скопировать код");
    btn.innerHTML = ICONS.copy;

    btn.addEventListener("click", async () => {
      const text = pre.querySelector("code")?.innerText || pre.innerText;
      try {
        await navigator.clipboard.writeText(text);
        btn.innerHTML = ICONS.check;
        btn.classList.add("copied");
        showToast("Скопировано", "success");
        setTimeout(() => {
          btn.innerHTML = ICONS.copy;
          btn.classList.remove("copied");
        }, 1800);
      } catch {
        showToast("Не удалось скопировать", "error");
      }
    });

    pre.parentNode.insertBefore(wrap, pre);
    wrap.append(btn, pre);
  });
}

// КАСТОМНЫЙ КУРСОР

function initCursor() {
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

    const isInteractive = Boolean(
      e.target.closest("button, a, select, label, [role='button'], .doc-card")
    );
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

// КАСТОМНЫЕ SELECT

function initCustomSelects() {
  document.querySelectorAll("select").forEach((select) => {
    if (select.dataset.customized) return;
    select.dataset.customized = "1";
    select.classList.add("native-select-hidden");

    const wrap = document.createElement("div");
    wrap.className = `cselect${select.disabled ? " is-disabled" : ""}`;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "cselect-trigger";
    trigger.disabled = select.disabled;

    const labelSpan = document.createElement("span");
    labelSpan.className = "cselect-value";

    const arrowSpan = document.createElement("span");
    arrowSpan.className = "cselect-arrow";
    arrowSpan.innerHTML = ICONS.chevron;

    trigger.append(labelSpan, arrowSpan);

    const menu = document.createElement("div");
    menu.className = "cselect-menu";

    const syncOptions = () => {
      menu.innerHTML = "";
      labelSpan.textContent = select.options[select.selectedIndex]?.textContent || "";

      Array.from(select.options).forEach((opt, idx) => {
        const isSelected = idx === select.selectedIndex;
        const item = document.createElement("button");
        item.type = "button";
        item.className = `cselect-option${isSelected ? " is-selected" : ""}`;
        item.disabled = opt.disabled;
        item.innerHTML = `<span>${escapeHtml(opt.textContent)}</span>${isSelected ? ICONS.check : ""}`;

        item.addEventListener("click", (e) => {
          e.stopPropagation();
          select.selectedIndex = idx;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          syncOptions();
          wrap.classList.remove("is-open");
        });

        menu.appendChild(item);
      });
    };

    syncOptions();

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasOpen = wrap.classList.contains("is-open");
      document
        .querySelectorAll(".cselect.is-open")
        .forEach((el) => el.classList.remove("is-open", "drop-up"));

      if (!wasOpen) {
        syncOptions();
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        if (spaceBelow < 220 && rect.top > spaceBelow) {
          wrap.classList.add("drop-up");
        }
        wrap.classList.add("is-open");
      }
    });

    select.parentNode.insertBefore(wrap, select);
    wrap.append(select, trigger, menu);
  });

  if (!window._cselectOutsideBound) {
    window._cselectOutsideBound = true;
    document.addEventListener("click", () => {
      document
        .querySelectorAll(".cselect.is-open")
        .forEach((el) => el.classList.remove("is-open"));
    });
  }
}

// ЗАПУСК ПРИЛОЖЕНИЯ

(async () => {
  applyTheme();
  initCursor();

  try {
    state.user = (await api("/auth/me")).user;
    const expectedRole = isAdmin ? "admin" : "duty_admin";

    if (state.user.role !== expectedRole) {
      location.href =
        state.user.role === "admin" ? "/admin_panel.html" : "/duty_admin.html";
      return;
    }

    await loadLibraryData();
    if (state.view === "users") {
      state.users = await api("/users");
    }
    render();
  } catch {
    location.href = "/";
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.showCategoriesModal) {
      state.showCategoriesModal = false;
      render();
    }
  });
})();