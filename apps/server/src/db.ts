import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

/** Roda `fn` numa transação (node:sqlite não tem o atalho do better-sqlite3). */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      friend_code TEXT NOT NULL UNIQUE,
      car INTEGER NOT NULL,
      lot_id TEXT NOT NULL UNIQUE,
      -- Onde o jogador está: null = em casa; senão o destino (JSON) da última viagem.
      location TEXT,
      created_at INTEGER NOT NULL
    );
    -- Uma linha por par (a < b). status: pending | accepted.
    CREATE TABLE IF NOT EXISTS friendships (
      a TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      requested_by TEXT NOT NULL,
      status TEXT NOT NULL,
      PRIMARY KEY (a, b)
    );
    CREATE TABLE IF NOT EXISTS trips (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      car INTEGER NOT NULL,
      route TEXT NOT NULL,
      start_at INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      destination TEXT,
      label TEXT,
      home INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS trips_end ON trips (start_at, duration_ms);
  `);
  // Decoração da casa (JSON de HouseState): cópia do que o jogador arrumou no aparelho.
  const columns = db.prepare('PRAGMA table_info(players)').all() as unknown as { name: string }[];
  if (!columns.some((c) => c.name === 'house')) db.exec('ALTER TABLE players ADD COLUMN house TEXT');
  return db;
}
