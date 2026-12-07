PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

BEGIN;

CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role_id INTEGER NOT NULL REFERENCES roles(id),
    full_name VARCHAR(100) NOT NULL DEFAULT '',
    login VARCHAR(100) NOT NULL UNIQUE COLLATE NOCASE,
    password_hash VARCHAR(60) NOT NULL,
    avatar_url TEXT,
    session_token TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name VARCHAR(100) NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS instructions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_instructions_category ON instructions(category_id);
CREATE INDEX IF NOT EXISTS idx_instructions_author ON instructions(author_id);
CREATE INDEX IF NOT EXISTS idx_instructions_updated ON instructions(updated_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS instructions_fts USING fts5(
    title,
    content,
    content='instructions',
    content_rowid='id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS instructions_ai AFTER INSERT ON instructions BEGIN
    INSERT INTO instructions_fts(rowid, title, content)
    VALUES (new.id, new.title, new.content);
END;

CREATE TRIGGER IF NOT EXISTS instructions_ad AFTER DELETE ON instructions BEGIN
    INSERT INTO instructions_fts(instructions_fts, rowid, title, content)
    VALUES ('delete', old.id, old.title, old.content);
END;

CREATE TRIGGER IF NOT EXISTS instructions_au AFTER UPDATE OF title, content ON instructions BEGIN
    INSERT INTO instructions_fts(instructions_fts, rowid, title, content)
    VALUES ('delete', old.id, old.title, old.content);
    INSERT INTO instructions_fts(rowid, title, content)
    VALUES (new.id, new.title, new.content);
END;

INSERT OR IGNORE INTO roles(name) VALUES ('admin');
INSERT OR IGNORE INTO roles(name) VALUES ('duty_admin');

INSERT OR IGNORE INTO categories(name) VALUES ('Общие инструкции');
INSERT OR IGNORE INTO categories(name) VALUES ('Серверы и оборудование');
INSERT OR IGNORE INTO categories(name) VALUES ('Сеть и доступ');
INSERT OR IGNORE INTO categories(name) VALUES ('Программное обеспечение');
INSERT OR IGNORE INTO categories(name) VALUES ('Резервное копирование');
INSERT OR IGNORE INTO categories(name) VALUES ('Аварийные ситуации');

COMMIT;