/* PostgreSQL arxa planı.
   DATABASE_URL varsa, bütün baza vəziyyəti Postgres-də saxlanılır.
   Server yaddaşda işləyir, hər dəyişiklik Postgres-ə yazılır.
*/
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const JSON_FILE = path.join(DATA_DIR, 'db.json');

let pool = null;
let cache = null;
let ready = false;
let pending = null;
let timer = null;

function isEnabled() {
  return ready && !!process.env.DATABASE_URL;
}

function loadSeed() {
  try {
    if (!fs.existsSync(JSON_FILE)) return {};
    const raw = fs.readFileSync(JSON_FILE, 'utf-8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

async function init() {
  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL yoxdur — JSON baza ilə davam edilir.');
    return false;
  }

  const { Pool } = require('pg');
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const existing = await pool.query('SELECT data FROM app_state WHERE id = 1');

  if (existing.rows.length > 0) {
    cache = existing.rows[0].data;
    console.log('Postgres bazası yükləndi.');
  } else {
    cache = loadSeed();
    await pool.query(
      'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET data = $1',
      [JSON.stringify(cache)]
    );
    console.log('Postgres bazası ilk dəfə yaradıldı (JSON-dan köçürüldü).');
  }

  ready = true;
  return true;
}

function getDb() {
  if (!cache) cache = loadSeed();
  return cache;
}

let writing = Promise.resolve();

function saveDb(data) {
  cache = data;
  if (!ready || !pool) return;

  // Hər dəyişikliyi dərhal Postgres-ə yaz (növbə ilə, itki olmasın)
  writing = writing
    .then(() => pool.query(
      'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = now()',
      [JSON.stringify(data)]
    ))
    .catch(e => console.warn('Postgres yazı xətası:', e.message));
}

async function flushNow() {
  try {
    await writing;
  } catch (e) {
    console.warn('Postgres flush xətası:', e.message);
  }
}

async function close() {
  try { await flushNow(); } catch (e) { /* sus */ }
  try { await pool?.end(); } catch (e) { /* sus */ }
}

process.on('SIGTERM', async () => { await close(); process.exit(0); });
process.on('SIGINT', async () => { await close(); process.exit(0); });

module.exports = { init, getDb, saveDb, isEnabled, flushNow, close };
