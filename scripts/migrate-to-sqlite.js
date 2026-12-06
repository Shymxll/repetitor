/* db.json -> data/repetitor.db köçürmə skripti
   İstifadə:  npm install   (bir dəfə)
              node scripts/migrate-to-sqlite.js
   Mövcud db.json dəyişmir; əvvəlcə onun nüsxəsi götürülür.
*/
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const JSON_FILE = path.join(DATA_DIR, 'db.json');
const DB_FILE = path.join(DATA_DIR, 'repetitor.db');
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

if (!fs.existsSync(JSON_FILE)) {
  console.error('❌ data/db.json tapılmadı.');
  process.exit(1);
}

const raw = fs.readFileSync(JSON_FILE, 'utf-8').replace(/^\uFEFF/, '');
let data;
try {
  data = JSON.parse(raw);
} catch (e) {
  console.error('❌ db.json düzgün JSON deyil:', e.message);
  process.exit(1);
}

// Ehtiyat nüsxə
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupFile = path.join(DATA_DIR, `db.json.before-sqlite-${stamp}`);
fs.copyFileSync(JSON_FILE, backupFile);
console.log('💾 Ehtiyat nüsxə:', path.basename(backupFile));

const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.exec(fs.readFileSync(SCHEMA_FILE, 'utf-8'));

const insertItem = db.prepare(`
  INSERT OR REPLACE INTO items (collection, id, teacherId, groupId, studentId, date, createdAt, data)
  VALUES (@collection, @id, @teacherId, @groupId, @studentId, @date, @createdAt, @data)
`);

const setMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');

let total = 0;
const counts = {};

const migrate = db.transaction(() => {
  for (const [collection, value] of Object.entries(data)) {
    if (collection === 'settings') {
      setMeta.run('settings', JSON.stringify(value || {}));
      continue;
    }

    if (!Array.isArray(value)) {
      setMeta.run(collection, JSON.stringify(value));
      continue;
    }

    value.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;

      const id = String(item.id || `${collection}_${index + 1}`);

      insertItem.run({
        collection,
        id,
        teacherId: item.teacherId || null,
        groupId: item.groupId || null,
        studentId: item.studentId || null,
        date: item.date || null,
        createdAt: item.createdAt || null,
        data: JSON.stringify(item)
      });

      total++;
      counts[collection] = (counts[collection] || 0) + 1;
    });
  }

  setMeta.run('migratedAt', new Date().toISOString());
  setMeta.run('source', 'db.json');
});

migrate();

console.log(`✅ Köçürüldü: ${total} qeyd`);
Object.entries(counts).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => {
  console.log(`   ${k}: ${v}`);
});

db.close();
console.log('✅ Yeni baza:', DB_FILE);
