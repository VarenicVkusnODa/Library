import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { authenticate, requireAdmin } from "./middleware.js";

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("JWT_SECRET должен содержать не менее 32 символов. Создайте .env по образцу .env.example");
  process.exit(1);
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.COOKIE_SECURE === "true"
};

const BCRYPT_ROUNDS = 12;
const LOGIN_PATTERN = /^[a-zA-Z0-9._-]{3,80}$/;

const app = express();

app.use(helmet({
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      fontSrc: ["'self'", "data:"]
    }
  }
}));
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use("/api/auth/login", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
}));

const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Слишком много операций смены пароля. Попробуйте позже." }
});

// --- ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ---

const cleanText = (value, maxLength = 10000) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

const parsePositiveId = (raw) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const formatUser = (user) => ({
  id: user.id,
  login: user.login,
  full_name: user.full_name,
  role: user.role,
  avatar: user.avatar
});

function findUserById(id) {
  return db.prepare(`
    SELECT u.id, u.login, u.full_name, r.name AS role, u.avatar
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = ?
  `).get(id);
}

function getAdminCount() {
  return db.prepare(`
    SELECT COUNT(*) AS count
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE r.name = 'admin'
  `).get().count;
}

function getRoleId(roleName) {
  const normalized = roleName === "admin" ? "admin" : "duty_admin";
  return db.prepare("SELECT id FROM roles WHERE name = ?").get(normalized)?.id;
}

// --- АВТОРИЗАЦИЯ И ПРОФИЛЬ ---

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mini-library" });
});

app.post("/api/auth/login", (req, res) => {
  try {
    const login = cleanText(req.body?.login, 80);
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!login || !password) {
      return res.status(400).json({ error: "Введите логин и пароль" });
    }

    const account = db.prepare(`
      SELECT u.*, r.name AS role
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE u.login = ? COLLATE NOCASE
    `).get(login);

    if (!account || !bcrypt.compareSync(password, account.password_hash)) {
      return res.status(401).json({ error: "Неверный логин или пароль" });
    }

    const token = jwt.sign(
      { id: account.id, login: account.login, role: account.role, token_version: account.token_version },
      JWT_SECRET,
      { expiresIn: "8h" }
    );

    res.cookie("token", token, { ...COOKIE_OPTIONS, maxAge: 8 * 60 * 60 * 1000 });
    return res.json({ user: formatUser(findUserById(account.id)) });
  } catch (error) {
    console.error("Ошибка авторизации:", error);
    return res.status(500).json({ error: "Внутренняя ошибка при входе." });
  }
});

app.post("/api/auth/logout", authenticate, (_req, res) => {
  res.clearCookie("token", COOKIE_OPTIONS);
  res.json({ ok: true });
});

app.get("/api/auth/me", authenticate, (req, res) => {
  const user = findUserById(req.user.id);
  if (!user) return res.status(404).json({ error: "Пользователь не найден" });
  res.json({ user: formatUser(user) });
});

app.put("/api/users/me/avatar", authenticate, (req, res) => {
  const avatar = req.body?.avatar;

  if (avatar === null) {
    db.prepare("UPDATE users SET avatar = NULL WHERE id = ?").run(req.user.id);
    return res.json({ ok: true });
  }

  if (typeof avatar !== "string") {
    return res.status(400).json({ error: "Некорректный файл аватара" });
  }

  const match = avatar.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) {
    return res.status(400).json({ error: "Поддерживаются только PNG, JPG и WebP" });
  }

  const imageBuffer = Buffer.from(match[2], "base64");
  if (imageBuffer.length > 2 * 1024 * 1024) {
    return res.status(413).json({ error: "Размер аватара не должен превышать 2 МБ" });
  }

  const mime = match[1];
  const isPng =
    mime === "image/png" &&
    imageBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg =
    mime === "image/jpeg" &&
    imageBuffer[0] === 0xff &&
    imageBuffer[1] === 0xd8 &&
    imageBuffer[2] === 0xff;
  const isWebp =
    mime === "image/webp" &&
    imageBuffer.toString("ascii", 0, 4) === "RIFF" &&
    imageBuffer.toString("ascii", 8, 12) === "WEBP";

  if (!imageBuffer.length || !(isPng || isJpeg || isWebp)) {
    return res.status(400).json({ error: "Содержимое файла не соответствует формату изображения" });
  }

  db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(avatar, req.user.id);
  res.json({ ok: true });
});

app.delete("/api/users/me", authenticate, requireAdmin, (req, res) => {
  const user = findUserById(req.user.id);
  if (!user) return res.status(404).json({ error: "Пользователь не найден" });

  if (user.role === "admin" && getAdminCount() <= 1) {
    return res.status(400).json({ error: "Нельзя удалить последнего администратора" });
  }

  const deleteAccount = db.transaction(() => {
    const successor = db.prepare(`
      SELECT u.id
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'admin' AND u.id != ?
      LIMIT 1
    `).get(req.user.id);

    if (successor) {
      db.prepare("UPDATE instructions SET author_id = ? WHERE author_id = ?")
        .run(successor.id, req.user.id);
    } else {
      db.prepare("DELETE FROM instructions WHERE author_id = ?").run(req.user.id);
    }

    db.prepare("DELETE FROM users WHERE id = ?").run(req.user.id);
  });

  deleteAccount();
  res.clearCookie("token", COOKIE_OPTIONS);
  res.json({ ok: true });
});

// --- КАТЕГОРИИ ---

app.get("/api/categories", authenticate, (_req, res) => {
  const categories = db.prepare(`
    SELECT c.id, c.name, COUNT(i.id) AS instruction_count
    FROM categories c
    LEFT JOIN instructions i ON i.category_id = c.id
    GROUP BY c.id
    ORDER BY c.name COLLATE NOCASE
  `).all();

  res.json(categories);
});

app.post("/api/categories", authenticate, requireAdmin, (req, res) => {
  const name = cleanText(req.body?.name, 100);
  if (!name) return res.status(400).json({ error: "Укажите название категории" });

  try {
    const info = db.prepare("INSERT INTO categories(name) VALUES (?)").run(name);
    res.status(201).json({ id: info.lastInsertRowid, name });
  } catch {
    res.status(409).json({ error: "Категория с таким названием уже существует" });
  }
});

app.put("/api/categories/:id", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  const name = cleanText(req.body?.name, 100);

  if (!id) return res.status(400).json({ error: "Некорректный ID категории" });
  if (!name) return res.status(400).json({ error: "Укажите название категории" });

  try {
    const info = db.prepare("UPDATE categories SET name = ? WHERE id = ?").run(name, id);
    if (!info.changes) return res.status(404).json({ error: "Категория не найдена" });
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: "Название уже используется" });
  }
});

app.delete("/api/categories/:id", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный ID категории" });

  try {
    const info = db.prepare("DELETE FROM categories WHERE id = ?").run(id);
    if (!info.changes) return res.status(404).json({ error: "Категория не найдена" });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Ошибка при удалении категории" });
  }
});

// --- ИНСТРУКЦИИ ---

app.get("/api/instructions", authenticate, (req, res) => {
  const query = cleanText(req.query.q, 150);
  const categoryId = parsePositiveId(req.query.categoryId);

  if (!query) {
    const rows = db.prepare(`
      SELECT i.id, i.title, i.category_id, c.name AS category_name,
             i.author_id, u.full_name AS author, i.created_at, i.updated_at,
             substr(i.content, 1, 220) AS excerpt
      FROM instructions i
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = i.author_id
      WHERE (? IS NULL OR i.category_id = ?)
      ORDER BY i.updated_at DESC
      LIMIT 100
    `).all(categoryId, categoryId);

    return res.json(rows);
  }

  const terms = query
    .replace(/[^\p{L}\p{N}\s_-]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);

  if (!terms.length) return res.json([]);

  const ftsQuery = terms.map((term) => `"${term.replaceAll('"', "")}"*`).join(" AND ");

  try {
    const rows = db.prepare(`
      SELECT i.id, i.title, i.category_id, c.name AS category_name,
             i.author_id, u.full_name AS author, i.created_at, i.updated_at,
             snippet(instructions_fts, 1, '', '', ' … ', 12) AS excerpt
      FROM instructions_fts
      JOIN instructions i ON i.id = instructions_fts.rowid
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = i.author_id
      WHERE instructions_fts MATCH ? AND (? IS NULL OR i.category_id = ?)
      ORDER BY i.updated_at DESC
      LIMIT 100
    `).all(ftsQuery, categoryId, categoryId);

    return res.json(rows);
  } catch {
    return res.json([]);
  }
});

app.get("/api/instructions/:id", authenticate, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный ID инструкции" });

  const instruction = db.prepare(`
    SELECT i.*, c.name AS category_name, u.full_name AS author
    FROM instructions i
    JOIN categories c ON c.id = i.category_id
    JOIN users u ON u.id = i.author_id
    WHERE i.id = ?
  `).get(id);

  if (!instruction) return res.status(404).json({ error: "Инструкция не найдена" });
  res.json(instruction);
});

app.post("/api/instructions", authenticate, requireAdmin, (req, res) => {
  const title = cleanText(req.body?.title, 200);
  const content = cleanText(req.body?.content, 50000);
  const categoryId = parsePositiveId(req.body?.category_id);

  if (!title || !content || !categoryId) {
    return res.status(400).json({ error: "Заполните заголовок, категорию и текст" });
  }

  const categoryExists = db.prepare("SELECT id FROM categories WHERE id = ?").get(categoryId);
  if (!categoryExists) {
    return res.status(400).json({ error: "Категория не найдена" });
  }

  const info = db.prepare(`
    INSERT INTO instructions (category_id, author_id, title, content)
    VALUES (?, ?, ?, ?)
  `).run(categoryId, req.user.id, title, content);

  res.status(201).json({ id: info.lastInsertRowid });
});

app.put("/api/instructions/:id", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  const title = cleanText(req.body?.title, 200);
  const content = cleanText(req.body?.content, 50000);
  const categoryId = parsePositiveId(req.body?.category_id);

  if (!id) return res.status(400).json({ error: "Некорректный ID инструкции" });
  if (!title || !content || !categoryId) {
    return res.status(400).json({ error: "Заполните все поля" });
  }

  const info = db.prepare(`
    UPDATE instructions
    SET title = ?, content = ?, category_id = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(title, content, categoryId, id);

  if (!info.changes) return res.status(404).json({ error: "Инструкция не найдена" });
  res.json({ ok: true });
});

app.delete("/api/instructions/:id", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный ID инструкции" });

  const info = db.prepare("DELETE FROM instructions WHERE id = ?").run(id);
  if (!info.changes) return res.status(404).json({ error: "Инструкция не найдена" });
  res.json({ ok: true });
});

// --- УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ И БЭКАП ---

app.get("/api/users", authenticate, requireAdmin, (_req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.login, u.full_name, r.name AS role
    FROM users u
    JOIN roles r ON r.id = u.role_id
    ORDER BY u.id
  `).all();

  res.json(users);
});

app.put("/api/users/:id/password", authenticate, requireAdmin, passwordChangeLimiter, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный пользователь" });

  const adminPassword = typeof req.body?.admin_password === "string" ? req.body.admin_password : "";
  if (!adminPassword) {
    return res.status(400).json({ error: "Введите свой пароль для подтверждения операции" });
  }

  const admin = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
  if (!admin || !bcrypt.compareSync(adminPassword, admin.password_hash)) {
    return res.status(403).json({ error: "Неверный пароль администратора" });
  }

  const target = db.prepare(`
    SELECT u.id, u.login, r.name AS role
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = ?
  `).get(id);
  if (!target || !["admin", "duty_admin"].includes(target.role)) {
    return res.status(404).json({ error: "Пользователь не найден" });
  }

  const newPassword = typeof req.body?.new_password === "string" ? req.body.new_password : "";
  if (newPassword.length < 12 || Buffer.byteLength(newPassword, "utf8") > 72) {
    return res.status(400).json({
      error: "Пароль должен содержать не менее 12 символов и не более 72 байт в UTF-8"
    });
  }

  const passwordHash = bcrypt.hashSync(newPassword, BCRYPT_ROUNDS);
  const changePassword = db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`)
      .run(passwordHash, id);
    db.prepare(`INSERT INTO audit_log (actor_user_id, target_user_id, action) VALUES (?, ?, ?)`)
      .run(req.user.id, id, "admin_password_reset");
  });
  changePassword();

  res.set("Cache-Control", "no-store");
  res.json({ ok: true, login: target.login, password: newPassword, must_login_again: id === req.user.id });
});

app.post("/api/users", authenticate, requireAdmin, (req, res) => {
  const login = cleanText(req.body?.login, 80);
  const fullName = cleanText(req.body?.full_name, 100);
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const roleId = getRoleId(req.body?.role);

  if (!LOGIN_PATTERN.test(login)) {
    return res.status(400).json({
      error: "Логин: 3–80 символов, латиница, цифры, точка, дефис или подчёркивание"
    });
  }
  if (password.length < 10 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({
      error: "Пароль должен содержать не менее 10 символов и не более 72 байт в UTF-8"
    });
  }

  try {
    const info = db.prepare(`
      INSERT INTO users (role_id, full_name, login, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(roleId, fullName, login, bcrypt.hashSync(password, BCRYPT_ROUNDS));

    res.status(201).json({ id: info.lastInsertRowid });
  } catch {
    res.status(409).json({ error: "Такой логин уже существует" });
  }
});

app.put("/api/users/:id/role", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный пользователь" });

  const roleName = req.body?.role === "admin" ? "admin" : "duty_admin";
  if (id === req.user.id && roleName !== "admin") {
    return res.status(400).json({ error: "Нельзя снять роль администратора у собственной учетной записи" });
  }

  const info = db.prepare("UPDATE users SET role_id = ? WHERE id = ?")
    .run(getRoleId(roleName), id);

  if (!info.changes) return res.status(404).json({ error: "Пользователь не найден" });
  res.json({ ok: true });
});

app.delete("/api/users/:id", authenticate, requireAdmin, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: "Некорректный пользователь" });
  if (id === req.user.id) {
    return res.status(400).json({ error: "Нельзя удалить собственную учетную запись" });
  }

  const target = findUserById(id);
  if (!target) return res.status(404).json({ error: "Пользователь не найден" });

  if (target.role === "admin" && getAdminCount() <= 1) {
    return res.status(409).json({ error: "Нельзя удалить последнего администратора" });
  }

  const removeUser = db.transaction(() => {
    db.prepare("UPDATE instructions SET author_id = ? WHERE author_id = ?").run(req.user.id, id);
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
  });

  removeUser();
  res.json({ ok: true });
});

app.post("/api/backup", authenticate, requireAdmin, async (_req, res) => {
  const backupDir = path.resolve("./backups");
  fs.mkdirSync(backupDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = path.join(backupDir, `library-${timestamp}.sqlite`);

  try {
    await db.backup(destination);
    res.download(destination);
  } catch {
    res.status(500).json({ error: "Не удалось создать резервную копию" });
  }
});

// --- ОБРАБОТКА ОШИБОК И СТАТИКА ---

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API-маршрут не найден" });
});

app.use((error, req, res, next) => {
  console.error("Ошибка HTTP:", error);
  if (res.headersSent) return next(error);

  const status = error.status || 500;
  if (req.path.startsWith("/api/")) {
    return res.status(status).json({ error: "Ошибка обработки запроса на сервере" });
  }
  return res.status(status).send("Внутренняя ошибка сервера");
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "../dist");

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || "0.0.0.0";

app.listen(port, host, () => {
  console.log(`Сервер запущен: http://localhost:${port}`);
});