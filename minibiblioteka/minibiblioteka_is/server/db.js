import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

const dbPath = path.resolve(process.env.DB_PATH || "./data/library.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE CHECK(name IN ('admin','duty_admin'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  full_name VARCHAR(100) NOT NULL DEFAULT '',
  login VARCHAR(100) NOT NULL UNIQUE COLLATE NOCASE,
  password_hash VARCHAR(60) NOT NULL,
  session_token TEXT,
  access_level INTEGER,
  avatar TEXT
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name VARCHAR(100) NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS instructions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id),
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_instructions_category ON instructions(category_id);
CREATE INDEX IF NOT EXISTS idx_instructions_author ON instructions(author_id);
CREATE INDEX IF NOT EXISTS idx_instructions_updated ON instructions(updated_at DESC);
`);

// Миграция для добавления колонки avatar, если база была создана ранее
try {
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT;");
} catch (e) {
  // Колонка уже существует, игнорируем ошибку
}

db.exec("DROP TABLE IF EXISTS audit_log");

db.exec(`
CREATE VIRTUAL TABLE IF NOT EXISTS instructions_fts USING fts5(
  title, content, content='instructions', content_rowid='id', tokenize='unicode61'
);
CREATE TRIGGER IF NOT EXISTS instructions_ai AFTER INSERT ON instructions BEGIN
  INSERT INTO instructions_fts(rowid,title,content) VALUES(new.id,new.title,new.content);
END;
CREATE TRIGGER IF NOT EXISTS instructions_ad AFTER DELETE ON instructions BEGIN
  INSERT INTO instructions_fts(instructions_fts,rowid,title,content)
  VALUES('delete',old.id,old.title,old.content);
END;
CREATE TRIGGER IF NOT EXISTS instructions_au AFTER UPDATE ON instructions BEGIN
  INSERT INTO instructions_fts(instructions_fts,rowid,title,content)
  VALUES('delete',old.id,old.title,old.content);
  INSERT INTO instructions_fts(rowid,title,content) VALUES(new.id,new.title,new.content);
END;
`);

const insertRole = db.prepare("INSERT OR IGNORE INTO roles(name) VALUES (?)");
insertRole.run("admin");
insertRole.run("duty_admin");

const insertCategory = db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)");
insertCategory.run("Общие инструкции");
insertCategory.run("Серверы и оборудование");
insertCategory.run("Сеть и доступ");
insertCategory.run("Программное обеспечение");
insertCategory.run("Резервное копирование");
insertCategory.run("Аварийные ситуации");

const adminName = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD || "admin123";
const exists = db.prepare("SELECT id FROM users WHERE login = ?").get(adminName);
if (!exists) {
  const role = db.prepare("SELECT id FROM roles WHERE name='admin'").get();
  db.prepare(`INSERT INTO users(role_id,full_name,login,password_hash) VALUES(?,?,?,?)`)
    .run(role.id, "Системный администратор", adminName, bcrypt.hashSync(adminPassword, 12));
}

const dutyName = process.env.DUTY_ADMIN_USERNAME || "duty_admin";
const dutyPassword = process.env.DUTY_ADMIN_PASSWORD || "duty_admin123";
const dutyExists = db.prepare("SELECT id FROM users WHERE login = ?").get(dutyName);
if (!dutyExists) {
  const role = db.prepare("SELECT id FROM roles WHERE name='duty_admin'").get();
  db.prepare(`INSERT INTO users(role_id,full_name,login,password_hash) VALUES(?,?,?,?)`)
    .run(role.id, "Дежурный администратор", dutyName, bcrypt.hashSync(dutyPassword, 12));
}
export const dbFilePath = dbPath;