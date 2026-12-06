/* SQLite arxa planı.
   dbService readDb/writeDb bu fayla keçid edə bilər.
   Aktiv olması üçün data/repetitor.db mövcud olmalıdır (migrate skripti yaradır).
*/
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'repetitor.db');

let db = null;
let Database = null;

function loadDriver() {
  if (!Database) {
    // Yalnız baza faylı varsa yüklənir; paket yoxdursa server JSON rejimində qalır.
    Database = require('better-sqlite3');
  }
  return Database;
}

function isEnabled() {
  if (process.env.USE_SQLITE === '0') return false;
  if (!fs.existsSync(DB_FILE)) return false;

  try {
    loadDriver();
    return true;
  } catch (e) {
    console.warn('SQLite sürücüsü tapılmadı — JSON bazası ilə davam edilir:', e.message);
    return false;
  }
}

function getConnection() {
  if (db) return db;
  const Driver = loadDriver();
  db = new Driver(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  return db;
}

function getDb() {
  const conn = getConnection();
  const result = {};

  const rows = conn.prepare('SELECT collection, id, data FROM items').all();
  rows.forEach(row => {
    if (!result[row.collection]) result[row.collection] = [];

    try {
      const item = JSON.parse(row.data);
      if (!item.id) item.id = row.id;
      result[row.collection].push(item);
    } catch (e) { /* zədələnmiş sətir keçilir */ }
  });

  const metaRows = conn.prepare('SELECT key, value FROM meta').all();
  const meta = {};
  metaRows.forEach(r => {
    try { meta[r.key] = JSON.parse(r.value); } catch (e) { meta[r.key] = r.value; }
  });

  if (meta.settings) result.settings = meta.settings;

  // Sabit boş kolleksiyalar (kod onları gözləyir)
  ['teachers', 'groups', 'students', 'assignments', 'submissions', 'messages', 'attendance', 'payments',
    'presence', 'lessonEvaluations', 'expenses', 'ads', 'leads', 'subscriptionTransactions',
    'commissionLedger', 'payouts', 'annualReports', 'walletLedger', 'paymentRequests'].forEach(c => {
    if (!Array.isArray(result[c])) result[c] = [];
  });

  return result;
}

const insertItem = (conn) => conn.prepare(`
  INSERT OR REPLACE INTO items (collection, id, teacherId, groupId, studentId, date, createdAt, data)
  VALUES (@collection, @id, @teacherId, @groupId, @studentId, @date, @createdAt, @data)
`);

function saveDb(data) {
  const conn = getConnection();
  const insert = insertItem(conn);
  const deleteStmt = conn.prepare('DELETE FROM items WHERE collection = ? AND id = ?');
  const setMeta = conn.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');

  const tx = conn.transaction(() => {
    for (const [collection, value] of Object.entries(data || {})) {
      if (collection === 'settings' || !Array.isArray(value)) {
        setMeta.run(collection, JSON.stringify(value ?? null));
        continue;
      }

      const ids = new Set();

      value.forEach((item, index) => {
        if (!item || typeof item !== 'object') return;

        const id = String(item.id || `${collection}_${index + 1}`);
        ids.add(id);

        insert.run({
          collection,
          id,
          teacherId: item.teacherId || null,
          groupId: item.groupId || null,
          studentId: item.studentId || null,
          date: item.date || null,
          createdAt: item.createdAt || null,
          data: JSON.stringify(item)
        });
      });

      // Silinmiş qeydləri bazadan da çıxar
      const existing = conn.prepare('SELECT id FROM items WHERE collection = ?').all(collection);
      existing.forEach(row => {
        if (!ids.has(row.id)) deleteStmt.run(collection, row.id);
      });
    }
  });

  tx();
}

module.exports = { isEnabled, getDb, saveDb, DB_FILE };
