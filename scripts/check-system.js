/* Sistem vəziyyətini yoxlama skripti
   İstifadə: node scripts/check-system.js
*/
const fs = require('fs');
const path = require('path');
const db = require('../services/dbService');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const UPLOADS_DIR = path.join(ROOT, 'uploads');

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else {
      try { total += fs.statSync(full).size; } catch (e) { /* sus */ }
    }
  }
  return total;
}

const mode = typeof db.getStorageMode === 'function' ? db.getStorageMode() : 'json';
const data = db.getDb();

console.log('=== RepetitorAI sistem yoxlaması ===');
console.log('Baza rejimi:', mode);
console.log('Müəllim:', (data.teachers || []).length);
console.log('Qrup:', (data.groups || []).length);
console.log('Şagird:', (data.students || []).length);
console.log('Ödəniş:', (data.payments || []).length);
console.log('Tapşırıq:', (data.assignments || []).length);
console.log('Təhvil:', (data.submissions || []).length);
console.log('Mesaj:', (data.messages || []).length);
console.log('Dərs qiymətləndirməsi:', (data.lessonEvaluations || []).length);
console.log('Backup sayı:', fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.json') || f.endsWith('.db')).length : 0);
console.log('Uploads ölçüsü:', (dirSize(UPLOADS_DIR) / 1024 / 1024).toFixed(1), 'MB');

if (mode === 'sqlite') {
  console.log('✅ SQLite aktivdir.');
} else {
  console.log('⚠️ Hələ JSON rejimindədir. Köçürmə üçün: node scripts/migrate-to-sqlite.js');
}
