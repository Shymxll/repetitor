/* PostgreSQL relational backend.
   Cədvəllər: teachers, groups, students, payments, attendance, assignments,
   submissions, messages, lesson_evaluations, expenses, leads, ads,
   payment_requests, wallet_ledger, commission_ledger, presence, settings,
   annual_reports.

   Server yaddaşda işləyir (sync API üçün), hər dəyişiklik Postgres cədvəllərinə yazılır.
*/
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const JSON_FILE = path.join(DATA_DIR, 'db.json');

let pool = null;
let cache = null;
let ready = false;
let writing = Promise.resolve();

const TABLES = {
  teachers: {
    table: 'teachers',
    columns: ['id', 'name', 'subject', 'username', 'password', 'phone', 'email', 'address', 'lat', 'lng',
      'status', 'commission_rate', 'wallet_balance', 'referral_code', 'referred_by', 'trial_expires_at',
      'charge_day', 'created_at']
  },
  groups: {
    table: 'groups',
    columns: ['id', 'teacher_id', 'name', 'subject', 'area', 'lat', 'lng', 'monthly_fee', 'max_students',
      'online_class_active', 'online_meeting_url', 'created_at']
  },
  students: {
    table: 'students',
    columns: ['id', 'teacher_id', 'group_id', 'name', 'username', 'password', 'parent_name', 'parent_phone',
      'target_score', 'fee_amount', 'created_at']
  },
  payments: {
    table: 'payments',
    columns: ['id', 'student_id', 'teacher_id', 'group_id', 'amount', 'date', 'method', 'note', 'created_at']
  },
  attendance: {
    table: 'attendance',
    columns: ['id', 'student_id', 'group_id', 'date', 'present', 'method', 'created_at']
  },
  assignments: {
    table: 'assignments',
    columns: ['id', 'teacher_id', 'group_id', 'title', 'subject', 'created_at']
  },
  submissions: {
    table: 'submissions',
    columns: ['id', 'assignment_id', 'student_id', 'submitted_at', 'score']
  },
  messages: {
    table: 'messages',
    columns: ['id', 'teacher_id', 'student_id', 'group_id', 'channel', 'type', 'text', 'created_at']
  },
  lessonEvaluations: {
    table: 'lesson_evaluations',
    columns: ['id', 'student_id', 'teacher_id', 'date', 'score', 'created_at']
  },
  expenses: {
    table: 'expenses',
    columns: ['id', 'teacher_id', 'amount', 'date', 'note', 'created_at']
  },
  leads: {
    table: 'leads',
    columns: ['id', 'name', 'phone', 'subject', 'created_at']
  },
  ads: {
    table: 'ads',
    columns: ['id', 'title', 'text', 'active', 'created_at']
  },
  paymentRequests: {
    table: 'payment_requests',
    columns: ['id', 'teacher_id', 'amount', 'status', 'created_at']
  },
  walletLedger: {
    table: 'wallet_ledger',
    columns: ['id', 'teacher_id', 'amount', 'type', 'created_at']
  },
  commissionLedger: {
    table: 'commission_ledger',
    columns: ['id', 'teacher_id', 'from_teacher_id', 'amount', 'created_at']
  },
  presence: {
    table: 'presence',
    columns: ['id', 'student_id', 'teacher_id', 'group_id', 'date', 'in_at', 'last_seen_at', 'out_at',
      'active', 'method']
  },
  annualReports: {
    table: 'annual_reports',
    columns: ['id', 'teacher_id', 'year']
  },
  subscriptionTransactions: {
    table: 'subscription_transactions',
    columns: ['id', 'teacher_id', 'student_id', 'amount', 'status', 'created_at']
  },
  payouts: {
    table: 'payouts',
    columns: ['id', 'teacher_id', 'amount', 'date', 'note', 'created_at']
  },
  platformExpenses: {
    table: 'platform_expenses',
    columns: ['id', 'amount', 'category', 'note', 'date', 'created_at']
  }
};

const ALL_COLLECTIONS = [
  'teachers', 'groups', 'students', 'assignments', 'submissions', 'messages', 'attendance', 'payments',
  'presence', 'lessonEvaluations', 'expenses', 'ads', 'leads', 'paymentRequests', 'walletLedger',
  'commissionLedger', 'annualReports', 'subscriptionTransactions', 'payouts', 'platformExpenses'
];

function isEnabled() {
  return ready && !!process.env.DATABASE_URL;
}

function loadSeed() {
  try {
    if (!fs.existsSync(JSON_FILE)) return null;
    const raw = fs.readFileSync(JSON_FILE, 'utf-8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

async function ensureSchema(conn) {
  const schemaFile = path.join(__dirname, '..', 'scripts', 'pg-schema.sql');
  if (fs.existsSync(schemaFile)) {
    await conn.query(fs.readFileSync(schemaFile, 'utf-8'));
  }
}

async function loadFromTables(conn) {
  const data = {};

  for (const [collection, meta] of Object.entries(TABLES)) {
    const result = await conn.query(`SELECT * FROM ${meta.table}`);
    data[collection] = result.rows.map(row => {
      const item = {};
      meta.columns.forEach(col => {
        const key = camel(col);
        if (row[col] !== null && row[col] !== undefined) item[key] = toIso(row[col]);
      });
      if (row.extra) Object.assign(item, row.extra);
      return item;
    });
  }

  const settingsRows = await conn.query('SELECT key, value FROM settings');
  data.settings = {};
  settingsRows.rows.forEach(r => { data.settings[r.key] = r.value; });

  ALL_COLLECTIONS.forEach(c => {
    if (!Array.isArray(data[c])) data[c] = [];
  });

  return data;
}

function camel(snake) {
  return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

async function seedFromAppState(conn) {
  const has = await conn.query("SELECT to_regclass('public.app_state') AS t");
  if (!has.rows[0].t) return null;

  const r = await conn.query('SELECT data FROM app_state WHERE id = 1');
  if (r.rows.length === 0) return null;
  return r.rows[0].data;
}

async function init() {
  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL yoxdur — JSON baza ilə davam edilir.');
    return false;
  }

  const { Pool } = require('pg');
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

  // DB yenidən başladıqda proses çökməsin
  pool.on('error', (err) => {
    console.warn('Postgres bağlantı xətası:', err.message);
  });

  await ensureSchema(pool);

  const loaded = await loadFromTables(pool);
  const hasData = ALL_COLLECTIONS.some(c => (loaded[c] || []).length > 0);

  if (hasData) {
    cache = loaded;
  } else {
    // Köhnə app_state və ya db.json-dan ilk köçürmə
    const legacy = await seedFromAppState(pool) || loadSeed() || {};
    cache = legacy;
    await persistAll(pool, legacy);
    console.log('Postgres relational baza ilk dəfə dolduruldu.');
  }

  ready = true;
  return true;
}

function getDb() {
  if (!cache) cache = loadSeed() || {};
  return cache;
}

function saveDb(data) {
  cache = data;
  if (!ready || !pool) return;

  writing = writing
    .then(() => persistAll(pool, data))
    .catch(e => console.warn('Postgres yazı xətası:', e.message));
}

function cleanValue(value) {
  if (value === undefined) return null;
  if (value === '') return null;
  if (typeof value === 'object' && value !== null && !(value instanceof Date)) return JSON.stringify(value);
  return value;
}

async function persistAll(conn, data) {
  const client = await conn.connect();

  try {
    await client.query('BEGIN');

    for (const [collection, meta] of Object.entries(TABLES)) {
      const items = Array.isArray(data[collection]) ? data[collection] : [];
      const ids = [];

      for (const item of items) {
        if (!item || typeof item !== 'object' || !item.id) continue;

        ids.push(String(item.id));

        const cols = meta.columns;
        const values = cols.map(col => {
          const value = item[camel(col)];
          return cleanValue(value);
        });

        const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
        const updates = cols.filter(c => c !== 'id').map(c => `${c} = EXCLUDED.${c}`).join(', ');

        await client.query(
          `INSERT INTO ${meta.table} (${cols.join(', ')}) VALUES (${placeholders})
           ON CONFLICT (id) DO UPDATE SET ${updates}`,
          values
        );

        const extra = {};
        Object.keys(item).forEach(key => {
          if (!cols.includes(snake(key)) && key !== 'id') extra[key] = item[key];
        });

        if (Object.keys(extra).length > 0) {
          await client.query(`UPDATE ${meta.table} SET extra = $1 WHERE id = $2`, [JSON.stringify(extra), String(item.id)]);
        }
      }

      if (ids.length > 0) {
        await client.query(`DELETE FROM ${meta.table} WHERE id NOT IN (${ids.map((_, i) => `$${i + 1}`).join(', ')})`, ids);
      } else {
        await client.query(`DELETE FROM ${meta.table}`);
      }
    }

    // settings
    const settings = data.settings || {};
    for (const [key, value] of Object.entries(settings)) {
      await client.query(
        'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [key, JSON.stringify(value)]
      );
    }

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

function snake(key) {
  return key.replace(/[A-Z]/g, c => '_' + c.toLowerCase());
}

async function flushNow() {
  try { await writing; } catch (e) { /* sus */ }
}

async function close() {
  await flushNow();
  try { await pool?.end(); } catch (e) { /* sus */ }
}

process.on('SIGTERM', async () => { await close(); process.exit(0); });
process.on('SIGINT', async () => { await close(); process.exit(0); });

async function dumpAll() {
  if (!pool) return null;

  const data = {};

  for (const [collection, meta] of Object.entries(TABLES)) {
    const result = await pool.query(`SELECT * FROM ${meta.table}`);
    data[collection] = result.rows;
  }

  const settingsRows = await pool.query('SELECT key, value FROM settings');
  data.settings = {};
  settingsRows.rows.forEach(r => { data.settings[r.key] = r.value; });

  return data;
}

module.exports = { init, getDb, saveDb, isEnabled, flushNow, close, dumpAll };
