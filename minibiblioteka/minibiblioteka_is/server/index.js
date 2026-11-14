import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, dbFilePath } from "./db.js";
import { authenticate, requireAdmin } from "./middleware.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET должен содержать не менее 32 символов. Создайте .env по образцу .env.example");
  process.exit(1);
}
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
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "10mb" })); // Увеличили лимит для Base64 аватарок
app.use(cookieParser());
app.use("/api/auth/login", rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));

function cleanText(v, max = 10000) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function publicUser(user) {
  return { id: user.id, login: user.login, full_name: user.full_name, role: user.role, avatar: user.avatar };
}
function userById(id) {
  return db.prepare(`SELECT u.id,u.login,u.full_name,r.name AS role, u.avatar
    FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?`).get(id);
}

app.get("/api/health", (_req,res) => res.json({ ok: true, service: "mini-library" }));

app.post("/api/auth/login", (req, res) => {
  try {
    const login = cleanText(req.body?.login, 80);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!login || !password) return res.status(400).json({ error: "Введите логин и пароль" });
    
    const row = db.prepare(`SELECT u.*,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id
                            WHERE u.login=? COLLATE NOCASE`).get(login);
    if (!row || !bcrypt.compareSync(password, row.password_hash)) {
      return res.status(401).json({ error: "Неверный логин или пароль" });
    }
    const token = jwt.sign({ id: row.id, login: row.login, role: row.role }, process.env.JWT_SECRET, { expiresIn: "8h" });
    res.cookie("token", token, { httpOnly: true, sameSite: "strict", secure: process.env.COOKIE_SECURE === "true", maxAge: 8 * 60 * 60 * 1000 });
    return res.status(200).json({ user: publicUser(userById(row.id)) });
  } catch (error) {
    console.error("Ошибка авторизации:", error);
    return res.status(500).json({ error: "Внутренняя ошибка при входе." });
  }
});

app.post("/api/auth/logout", authenticate, (req,res) => {
  res.clearCookie("token", { httpOnly: true, sameSite: "strict", secure: process.env.COOKIE_SECURE === "true" });
  res.json({ ok: true });
});

app.get("/api/auth/me", authenticate, (req,res) => res.json({ user: publicUser(userById(req.user.id)) }));

// СБРОС ПАРОЛЯ (ЗАБЫЛИ ПАРОЛЬ)
app.post("/api/auth/reset-password", (req, res) => {
  const login = cleanText(req.body?.login, 80);
  const newPassword = typeof req.body?.new_password === "string" ? req.body.new_password : "";
  if (!login || !newPassword || newPassword.length < 10) {
    return res.status(400).json({ error: "Укажите логин и новый пароль (минимум 10 символов)" });
  }
  const user = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
  if (!user) return res.status(404).json({ error: "Пользователь с таким логином не найден" });
  
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(newPassword, 12), user.id);
  res.json({ ok: true });
});

// ПРОФИЛЬ: СМЕНА АВАТАРКИ
app.put("/api/users/me/avatar", authenticate, (req, res) => {
  const avatar = typeof req.body?.avatar === "string" ? req.body.avatar : null;
  db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(avatar, req.user.id);
  res.json({ ok: true });
});

// ПРОФИЛЬ: СМЕНА ПАРОЛЯ
app.put("/api/users/me/password", authenticate, (req, res) => {
  const oldPassword = typeof req.body?.old_password === "string" ? req.body.old_password : "";
  const newPassword = typeof req.body?.new_password === "string" ? req.body.new_password : "";
  
  if (newPassword.length < 10) return res.status(400).json({ error: "Новый пароль должен содержать не менее 10 символов" });
  
  const user = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
  if (!bcrypt.compareSync(oldPassword, user.password_hash)) {
    return res.status(400).json({ error: "Неверный текущий пароль" });
  }
  
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(newPassword, 12), req.user.id);
  res.json({ ok: true });
});

// ПРОФИЛЬ: УДАЛЕНИЕ СВОЕГО АККАУНТА
app.delete("/api/users/me", authenticate, (req, res) => {
  const user = userById(req.user.id);
  
  if (user.role === "admin") {
    const admins = db.prepare("SELECT COUNT(*) AS n FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin'").get().n;
    if (admins <= 1) return res.status(400).json({ error: "Нельзя удалить последнего администратора" });
  }
  
  // Переназначаем инструкции другому админу (или удаляем, если админов больше нет)
  const otherAdmin = db.prepare("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' AND u.id != ?").get(req.user.id);
  if (otherAdmin) {
    db.prepare("UPDATE instructions SET author_id = ? WHERE author_id = ?").run(otherAdmin.id, req.user.id);
  } else {
    db.prepare("DELETE FROM instructions WHERE author_id = ?").run(req.user.id);
  }
  
  db.prepare("DELETE FROM users WHERE id = ?").run(req.user.id);
  res.clearCookie("token", { httpOnly: true, sameSite: "strict", secure: process.env.COOKIE_SECURE === "true" });
  res.json({ ok: true });
});


// --- ОСТАЛЬНЫЕ API (КАТЕГОРИИ, ИНСТРУКЦИИ, ПОЛЬЗОВАТЕЛИ) ---
app.get("/api/categories", authenticate, (_req,res) => {
  res.json(db.prepare(`SELECT c.id,c.name,COUNT(i.id) AS instruction_count
    FROM categories c LEFT JOIN instructions i ON i.category_id=c.id
    GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).all());
});

app.post("/api/categories", authenticate, requireAdmin, (req,res) => {
  const name = cleanText(req.body.name, 100);
  if (!name) return res.status(400).json({ error: "Укажите название категории" });
  try {
    const info = db.prepare("INSERT INTO categories(name) VALUES(?)").run(name);
    res.status(201).json({ id: info.lastInsertRowid, name });
  } catch { res.status(409).json({ error: "Категория с таким названием уже существует" }); }
});

app.put("/api/categories/:id", authenticate, requireAdmin, (req,res) => {
  const name = cleanText(req.body.name,100);
  if (!name) return res.status(400).json({ error:"Укажите название категории" });
  try {
    const info = db.prepare("UPDATE categories SET name=? WHERE id=?").run(name, req.params.id);
    if (!info.changes) return res.status(404).json({error:"Категория не найдена"});
    res.json({ok:true});
  } catch { res.status(409).json({error:"Название уже используется"}); }
});

app.delete("/api/categories/:id", authenticate, requireAdmin, (req,res) => {
  try {
    const info = db.prepare("DELETE FROM categories WHERE id=?").run(req.params.id);
    if (!info.changes) return res.status(404).json({error:"Категория не найдена"});
    res.json({ok:true});
  } catch { res.status(500).json({error:"Ошибка при удалении категории"}); }
});

app.get("/api/instructions", authenticate, (req,res) => {
  const q = cleanText(req.query.q, 150);
  const categoryId = Number(req.query.categoryId) || null;
  let rows;
  if (q) {
    const terms = q.replace(/[^\p{L}\p{N}\s_-]/gu," ").trim().split(/\s+/).filter(Boolean).slice(0,8);
    if (!terms.length) return res.json([]);
    const match = terms.map(t => `"${t.replaceAll('"','')}"*`).join(" AND ");
    try {
      rows = db.prepare(`SELECT i.id,i.title,i.category_id,c.name AS category_name,
        i.author_id,u.full_name AS author,i.created_at,i.updated_at,
        snippet(instructions_fts,1,'','', ' … ',12) AS excerpt
        FROM instructions_fts JOIN instructions i ON i.id=instructions_fts.rowid
        JOIN categories c ON c.id=i.category_id JOIN users u ON u.id=i.author_id
        WHERE instructions_fts MATCH ? AND (? IS NULL OR i.category_id=?)
        ORDER BY i.updated_at DESC LIMIT 100`).all(match,categoryId,categoryId);
    } catch { rows = []; }
  } else {
    rows = db.prepare(`SELECT i.id,i.title,i.category_id,c.name AS category_name,
      i.author_id,u.full_name AS author,i.created_at,i.updated_at,
      substr(i.content,1,220) AS excerpt
      FROM instructions i JOIN categories c ON c.id=i.category_id
      JOIN users u ON u.id=i.author_id
      WHERE (? IS NULL OR i.category_id=?) ORDER BY i.updated_at DESC LIMIT 100`)
      .all(categoryId,categoryId);
  }
  res.json(rows);
});

app.get("/api/instructions/:id", authenticate, (req,res) => {
  const row = db.prepare(`SELECT i.*,c.name AS category_name,u.full_name AS author
    FROM instructions i JOIN categories c ON c.id=i.category_id
    JOIN users u ON u.id=i.author_id WHERE i.id=?`).get(req.params.id);
  if (!row) return res.status(404).json({error:"Инструкция не найдена"});
  res.json(row);
});

app.post("/api/instructions", authenticate, requireAdmin, (req,res) => {
  const title = cleanText(req.body.title,200), content = cleanText(req.body.content,50000);
  const categoryId = Number(req.body.category_id);
  if (!title || !content || !categoryId) return res.status(400).json({error:"Заполните заголовок, категорию и текст"});
  if (!db.prepare("SELECT id FROM categories WHERE id=?").get(categoryId)) return res.status(400).json({error:"Категория не найдена"});
  const info = db.prepare("INSERT INTO instructions(category_id,author_id,title,content) VALUES(?,?,?,?)")
    .run(categoryId,req.user.id,title,content);
  res.status(201).json({id:info.lastInsertRowid});
});

app.put("/api/instructions/:id", authenticate, requireAdmin, (req,res) => {
  const title = cleanText(req.body.title,200), content = cleanText(req.body.content,50000);
  const categoryId = Number(req.body.category_id);
  if (!title || !content || !categoryId) return res.status(400).json({error:"Заполните все поля"});
  const info = db.prepare(`UPDATE instructions SET title=?,content=?,category_id=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=?`).run(title,content,categoryId,req.params.id);
  if (!info.changes) return res.status(404).json({error:"Инструкция не найдена"});
  res.json({ok:true});
});

app.delete("/api/instructions/:id", authenticate, requireAdmin, (req,res) => {
  const info = db.prepare("DELETE FROM instructions WHERE id=?").run(req.params.id);
  if (!info.changes) return res.status(404).json({error:"Инструкция не найдена"});
  res.json({ok:true});
});

app.get("/api/users", authenticate, requireAdmin, (_req,res) => {
  res.json(db.prepare(`SELECT u.id,u.login,u.full_name,r.name AS role
    FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id`).all());
});

app.post("/api/users", authenticate, requireAdmin, (req,res) => {
  const login = cleanText(req.body.login,80);
  const fullName = cleanText(req.body.full_name,100);
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const roleName = req.body.role === "admin" ? "admin" : "duty_admin";
  if (!/^[a-zA-Z0-9._-]{3,80}$/.test(login)) return res.status(400).json({error:"Логин: 3–80 символов, латиница, цифры, точка, дефис или подчёркивание"});
  if (password.length < 10) return res.status(400).json({error:"Пароль должен содержать не менее 10 символов"});
  const role = db.prepare("SELECT id FROM roles WHERE name=?").get(roleName);
  try {
    const info = db.prepare(`INSERT INTO users(role_id,full_name,login,password_hash) VALUES(?,?,?,?)`)
      .run(role.id,fullName,login,bcrypt.hashSync(password,12));
    res.status(201).json({id:info.lastInsertRowid});
  } catch { res.status(409).json({error:"Такой логин уже существует"}); }
});

app.put("/api/users/:id/role", authenticate, requireAdmin, (req,res) => {
  const roleName = req.body.role === "admin" ? "admin" : "duty_admin";
  if (Number(req.params.id) === req.user.id && roleName !== "admin") return res.status(400).json({error:"Нельзя снять роль администратора у собственной учетной записи"});
  const role = db.prepare("SELECT id FROM roles WHERE name=?").get(roleName);
  const info = db.prepare("UPDATE users SET role_id=? WHERE id=?").run(role.id,req.params.id);
  if (!info.changes) return res.status(404).json({error:"Пользователь не найден"});
  res.json({ok:true});
});

app.post("/api/backup", authenticate, requireAdmin, (req,res) => {
  const backupDir = path.resolve("./backups");
  fs.mkdirSync(backupDir,{recursive:true});
  const stamp = new Date().toISOString().replace(/[:.]/g,"-");
  const destination = path.join(backupDir,`library-${stamp}.sqlite`);
  const backup = db.backup(destination);
  backup.then(() => { res.download(destination); }).catch(() => res.status(500).json({error:"Не удалось создать резервную копию"}));
});

app.delete("/api/users/:id", authenticate, requireAdmin, (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({error:"Некорректный пользователь"});
  if (id === req.user.id) return res.status(400).json({error:"Нельзя удалить собственную учетную запись"});
  const target = userById(id);
  if (!target) return res.status(404).json({error:"Пользователь не найден"});
  if (target.role === "admin" && db.prepare("SELECT COUNT(*) AS n FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin'").get().n <= 1) {
    return res.status(409).json({error:"Нельзя удалить последнего администратора"});
  }
  const remove = db.transaction(() => {
    db.prepare("UPDATE instructions SET author_id=? WHERE author_id=?").run(req.user.id,id);
    db.prepare("DELETE FROM users WHERE id=?").run(id);
  });
  remove();
  res.json({ok:true});
});

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API-маршрут не найден" });
});
app.use((error, req, res, next) => {
  console.error("Ошибка HTTP:", error);
  if (res.headersSent) return next(error);
  if (req.path.startsWith("/api/")) {
    return res.status(error.status || 500).json({ error: "Ошибка обработки запроса на сервере" });
  }
  return res.status(error.status || 500).send("Внутренняя ошибка сервера");
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(__dirname,"../dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*",(req,res) => res.sendFile(path.join(dist,"index.html")));
}
const port = Number(process.env.PORT || 3001);
app.listen(port,process.env.HOST || "0.0.0.0",() => console.log(`Сервер запущен: http://localhost:${port}`));