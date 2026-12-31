// The database: one SQLite file, built into Node (no extra packages).
// Tables: users, companies, members (who belongs to which company, with a role),
// sessions (logins), invites, projects (saved designs), project_versions (restore points),
// products (company and platform catalog) and product_files (PDF spec sheets and brochures).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const MIGRATIONS = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE COLLATE NOCASE,
     name TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     created_at TEXT NOT NULL,
     failed_logins INTEGER NOT NULL DEFAULT 0,
     locked_until TEXT
   );
   CREATE TABLE companies (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('personal','company')),
     created_at TEXT NOT NULL
   );
   CREATE TABLE members (
     company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('owner','designer','sales')),
     created_at TEXT NOT NULL,
     PRIMARY KEY (company_id, user_id)
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL
   );
   CREATE TABLE invites (
     token_hash TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     email TEXT NOT NULL COLLATE NOCASE,
     role TEXT NOT NULL CHECK (role IN ('designer','sales')),
     invited_by TEXT NOT NULL REFERENCES users(id),
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL,
     accepted_at TEXT
   );
   CREATE TABLE projects (
     id TEXT PRIMARY KEY,
     company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
     created_by TEXT NOT NULL REFERENCES users(id),
     name TEXT NOT NULL,
     room_type TEXT NOT NULL,
     mode TEXT NOT NULL CHECK (mode IN ('guided','blank','jay')),
     design TEXT NOT NULL,
     version INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     deleted_at TEXT
   );
   CREATE INDEX projects_company ON projects(company_id, updated_at);
   CREATE TABLE project_versions (
     project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     design TEXT NOT NULL,
     saved_by TEXT NOT NULL,
     saved_at TEXT NOT NULL,
     label TEXT,
     PRIMARY KEY (project_id, version)
   );`,
  `ALTER TABLE users ADD COLUMN platform_role TEXT CHECK (platform_role IN ('admin'));
   ALTER TABLE users ADD COLUMN disabled_at TEXT;
   ALTER TABLE sessions ADD COLUMN admin_until TEXT;
   CREATE TABLE admin_audit (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at TEXT NOT NULL,
     admin_id TEXT NOT NULL,
     action TEXT NOT NULL,
     target TEXT,
     ip TEXT
   );`,
  `CREATE TABLE products (
     id TEXT PRIMARY KEY,
     company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,  -- NULL = platform product, shown to everyone
     name TEXT NOT NULL,
     brand TEXT NOT NULL DEFAULT '',
     room_type TEXT NOT NULL,
     category TEXT NOT NULL,
     data TEXT NOT NULL,
     created_by TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     deleted_at TEXT
   );
   CREATE INDEX products_company ON products(company_id, deleted_at, room_type);
   CREATE TABLE product_files (
     id TEXT PRIMARY KEY,
     product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
     company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     size INTEGER NOT NULL,
     sha256 TEXT NOT NULL,
     created_by TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX product_files_product ON product_files(product_id);`,
];

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
  const row = db.prepare('SELECT v FROM schema_version').get();
  let v = row ? row.v : 0;
  if (!row) db.prepare('INSERT INTO schema_version (v) VALUES (0)').run();
  for (; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.prepare('UPDATE schema_version SET v = ?').run(v + 1);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return db;
}

/** Run fn inside one transaction. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
