-- RepetitorAI SQLite sxemi (mərhələ 1)
-- Məlumatlar "items" cədvəlində saxlanılır: hər kolleksiya (students, groups, payments...)
-- üçün bir sətir. Tez-tez sorğulanan sahələr ayrıca sütunlarda indekslənir.

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS items (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  teacherId  TEXT,
  groupId    TEXT,
  studentId  TEXT,
  date       TEXT,
  createdAt  TEXT,
  data       TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);

CREATE INDEX IF NOT EXISTS idx_items_collection ON items(collection);
CREATE INDEX IF NOT EXISTS idx_items_teacher ON items(collection, teacherId);
CREATE INDEX IF NOT EXISTS idx_items_group ON items(collection, groupId);
CREATE INDEX IF NOT EXISTS idx_items_student ON items(collection, studentId);
CREATE INDEX IF NOT EXISTS idx_items_created ON items(collection, createdAt);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
