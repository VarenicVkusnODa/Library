import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

export const dbFilePath = path.resolve(process.env.DB_PATH || "./data/library.sqlite");
fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });

export const db = new Database(dbFilePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
  CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(name IN ('admin', 'duty_admin'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role_id INTEGER NOT NULL REFERENCES roles(id),
    full_name VARCHAR(100) NOT NULL DEFAULT '',
    login VARCHAR(100) NOT NULL UNIQUE COLLATE NOCASE,
    password_hash VARCHAR(60) NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 0,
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

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at DESC);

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

  CREATE TRIGGER IF NOT EXISTS instructions_au AFTER UPDATE ON instructions BEGIN
    INSERT INTO instructions_fts(instructions_fts, rowid, title, content)
    VALUES ('delete', old.id, old.title, old.content);
    INSERT INTO instructions_fts(rowid, title, content)
    VALUES (new.id, new.title, new.content);
  END;
`);

// Миграции для существующих БД
const userColumns = db.prepare("PRAGMA table_info(users)").all();
if (!userColumns.some((col) => col.name === "token_version")) {
  db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;");
}
if (!userColumns.some((col) => col.name === "avatar")) {
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT;");
}

const DEFAULT_CATEGORIES = [
  "Общие инструкции",
  "Серверы и оборудование",
  "Сеть и доступ",
  "Программное обеспечение",
  "Резервное копирование",
  "Аварийные ситуации"
];

const DEFAULT_INSTRUCTIONS = [
  {
    category: "Общие инструкции",
    title: "Регламент взаимодействия с районным интернет-провайдером при авариях",
    content: `## Цель регламента
Установление чёткого порядка действий дежурного администратора при обрыве связи со стороны районного интернет-провайдера для минимизации простоя баз данных.

## Первичная фиксация сбоя
1. Зафиксируйте точное время потери пакетов по данным систем мониторинга.
2. Проверьте статус на локальном маршрутизаторе (наличие линка на WAN-порту, состояние BGP/PPPoE-сессии).
3. Убедитесь, что проблема не связана с внутренним коммутатором или патч-кордом.

## Обращение в техническую поддержку провайдера
- Свяжитесь с дежурной службой районного провайдера по выделенному номеру договора.
- Назовите номер договора, внешний IP-адрес и результаты трассировки (\`mtr\` / \`traceroute\`).
- Запросите номер инцидента (тикета) и ориентировочное время восстановления канала (ETR).`
  },
  {
    category: "Серверы и оборудование",
    title: "Проверка состояния сервера СУБД PostgreSQL после восстановления канала связи",
    content: `## Проверка аппаратной и системной части
После возврата сетевой связности необходимо убедиться, что сервер СУБД работает в штатном режиме.

## Шаги диагностики
1. Подключитесь к серверу по SSH и проверьте время бесперебойной работы, чтобы исключить самопроизвольную перезагрузку:
\`\`\`bash
uptime
\`\`\`
2. Проверьте статус службы PostgreSQL и наличие активных процессов:
\`\`\`bash
systemctl status postgresql
ps aux | grep postgres
\`\`\`
3. Оцените свободное место на разделах с данными (\`PGDATA\`) и WAL-журналами:
\`\`\`bash
df -h /var/lib/postgresql
\`\`\`
4. Проверьте системный журнал и лог СУБД на наличие ошибок ввода-вывода или обрывов соединений:
\`\`\`bash
tail -n 100 /var/log/postgresql/postgresql-*-main.log
\`\`\``
  },
  {
    category: "Сеть и доступ",
    title: "Переключение маршрутизации сервера СУБД на резервный канал связи",
    content: `## Условия переключения
Если районный интернет-провайдер не восстанавливает связь в течение 15 минут, необходимо перевести трафик на резервный канал (второй провайдер или LTE-модем).

## Порядок действий на шлюзе
1. Проверьте доступность шлюза резервного провайдера:
\`\`\`bash
ping -c 4 <IP_резервного_шлюза>
\`\`\`
2. Измените маршрут по умолчанию или переключите активный WAN-интерфейс в панели управления маршрутизатором.
3. Проверьте правила межсетевого экрана (\`iptables\` / \`nftables\`), чтобы порт \`5432\` (или нестандартный порт PostgreSQL) был доступен только для разрешённых подсетей.

## Проверка связности
Убедитесь, что серверы приложений успешно подключаются к СУБД по новому маршруту и отсутствует высокая задержка (RTT).`
  },
  {
    category: "Программное обеспечение",
    title: "Устранение зависших транзакций и перезапуск служб PostgreSQL после сбоя сети",
    content: `## Проблема
При резком обрыве связи у провайдера на сервере PostgreSQL могут оставаться зависшие сессии (\`idle in transaction\`), удерживающие блокировки таблиц.

## Поиск и завершение зависших сессий
1. Подключитесь к консоли PostgreSQL:
\`\`\`bash
sudo -u postgres psql
\`\`\`
2. Найдите сессии, висящие в ожидании со времён сетевого сбоя:
\`\`\`sql
SELECT pid, usename, client_addr, state, query_start, query 
FROM pg_stat_activity 
WHERE state != 'idle' AND query_start < now() - interval '10 minutes';
\`\`\`
3. Принудительно завершите зависшие подключения:
\`\`\`sql
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = <ID_процесса>;
\`\`\`

## Перезапуск пулера соединений
Если используется **PgBouncer**, перезапустите его для сброса старых сетевых сокетов:
\`\`\`bash
systemctl restart pgbouncer
\`\`\``
  },
  {
    category: "Резервное копирование",
    title: "Синхронизация репликации и проверка архивации WAL после обрыва связи",
    content: `## Контроль отставания реплики
Во время отсутствия интернета резервный сервер (Standby) перестаёт получать WAL-сегменты от основного сервера (Primary).

## Проверка на основном сервере (Primary)
1. Проверьте статус репликации и отставание в байтах:
\`\`\`sql
SELECT client_addr, state, sent_lsn, write_lsn, replay_lsn, 
       pg_wal_lsn_diff(sent_lsn, replay_lsn) AS lag_bytes 
FROM pg_stat_replication;
\`\`\`
2. Убедитесь, что архивация WAL в удалённое хранилище возобновилась без ошибок:
\`\`\`sql
SELECT archived_count, last_archived_wal, failed_count, last_failed_wal 
FROM pg_stat_archiver;
\`\`\`

## Действия при критическом отставании
Если нужные WAL-сегменты уже удалены с Primary-сервера и реплика не может догнать мастер, выполните пересоздание реплики через \`pg_basebackup\` согласно регламенту.`
  },
  {
    category: "Аварийные ситуации",
    title: "Инструкция дежурного администратора по восстановлению сервера СУБД PostgreSQL после отказа провайдера",
    content: `> **Критичность:** Высокая. Нарушение связи с СУБД блокирует работу всех ключевых информационных систем.

## Этап 1. Локализация аварии (0–10 минут)
1. Зафиксируйте факт недоступности сервера СУБД извне.
2. Проверьте доступность сервера через локальную консоль (IPMI / KVM) или локальную сеть.
3. Убедитесь, что причиной является отказ оборудования районного интернет-провайдера, а не падение самого сервера.

## Этап 2. Перевод на резерв и защита данных (10–20 минут)
1. Активируйте резервный канал связи на пограничном маршрутизаторе.
2. Проверьте, что СУБД PostgreSQL не перешла в режим аварийного восстановления (Recovery Mode). При необходимости проверьте целостность кластера.

## Этап 3. Восстановление работы после возврата основного провайдера
1. После подтверждения от провайдера об устранении аварии верните маршрутизацию на основной канал.
2. Сбросьте зависшие клиентские сессии в \`pg_stat_activity\` и перезапустите пулер соединений (**PgBouncer**).
3. Убедитесь, что потоковая репликация и отправка резервных копий (WAL) вошли в норму.
4. Зафиксируйте время простоя и выполненные шаги в журнале дежурств.`
  }
];

function ensureUser({ roleName, fullName, login, password }) {
  const existing = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
  if (existing) return;

  const role = db.prepare("SELECT id FROM roles WHERE name = ?").get(roleName);
  db.prepare(`
    INSERT INTO users (role_id, full_name, login, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(role.id, fullName, login, bcrypt.hashSync(password, 12));
}

function seedDatabase() {
  const insertRole = db.prepare("INSERT OR IGNORE INTO roles (name) VALUES (?)");
  insertRole.run("admin");
  insertRole.run("duty_admin");

  const insertCategory = db.prepare("INSERT OR IGNORE INTO categories (name) VALUES (?)");
  for (const name of DEFAULT_CATEGORIES) {
    insertCategory.run(name);
  }

  const adminLogin = process.env.ADMIN_USERNAME || "admin";
  ensureUser({
    roleName: "admin",
    fullName: "Системный администратор",
    login: adminLogin,
    password: process.env.ADMIN_PASSWORD || "admin123"
  });

  ensureUser({
    roleName: "duty_admin",
    fullName: "Дежурный администратор",
    login: process.env.DUTY_ADMIN_USERNAME || "duty_admin",
    password: process.env.DUTY_ADMIN_PASSWORD || "duty_admin123"
  });

  const { total } = db.prepare("SELECT COUNT(*) AS total FROM instructions").get();
  if (total > 0) return;

  const author =
    db.prepare("SELECT id FROM users WHERE login = ?").get(adminLogin) ||
    db.prepare("SELECT id FROM users LIMIT 1").get();

  if (!author) return;

  const findCategory = db.prepare("SELECT id FROM categories WHERE name = ?");
  const insertInstruction = db.prepare(`
    INSERT INTO instructions (category_id, author_id, title, content)
    VALUES (?, ?, ?, ?)
  `);

  const insertAll = db.transaction((items) => {
    for (const item of items) {
      const category = findCategory.get(item.category);
      if (category) {
        insertInstruction.run(category.id, author.id, item.title, item.content);
      }
    }
  });

  insertAll(DEFAULT_INSTRUCTIONS);
}

seedDatabase();