// The part of Cloudflare D1 the functions use, backed by a real in-memory SQLite with the real schema.
import fs from 'fs';
import { createRequire } from 'module';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync('cloudflare/schema.sql', 'utf8'));
  const statement = (sql, args = []) => ({
    bind: (...a) => statement(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); },
  });
  return { prepare: (sql) => statement(sql), count: () => db.prepare('SELECT COUNT(*) AS n FROM ratings').get().n };
}
