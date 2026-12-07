-- RepetitorAI PostgreSQL sxemi (relational)
-- Core cədvəllər + naməlum sahələr üçün "extra" (keçid dövrü üçün)

CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  name TEXT,
  subject TEXT,
  username TEXT,
  password TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  status TEXT,
  commission_rate NUMERIC DEFAULT 0,
  wallet_balance NUMERIC DEFAULT 0,
  referral_code TEXT,
  referred_by TEXT,
  trial_expires_at TIMESTAMPTZ,
  charge_day INTEGER,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE CASCADE,
  name TEXT,
  subject TEXT,
  area TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  monthly_fee NUMERIC DEFAULT 0,
  max_students INTEGER,
  online_class_active BOOLEAN DEFAULT false,
  online_meeting_url TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE CASCADE,
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  name TEXT,
  username TEXT,
  password TEXT,
  parent_name TEXT,
  parent_phone TEXT,
  target_score INTEGER,
  fee_amount NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  teacher_id TEXT,
  group_id TEXT,
  amount NUMERIC DEFAULT 0,
  date DATE,
  method TEXT,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  group_id TEXT,
  date DATE,
  present BOOLEAN DEFAULT false,
  method TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  group_id TEXT,
  title TEXT,
  subject TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  assignment_id TEXT,
  student_id TEXT,
  submitted_at TIMESTAMPTZ,
  score NUMERIC,
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  student_id TEXT,
  group_id TEXT,
  channel TEXT,
  type TEXT,
  text TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS lesson_evaluations (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  teacher_id TEXT,
  date DATE,
  score NUMERIC,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  amount NUMERIC DEFAULT 0,
  date DATE,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT,
  phone TEXT,
  subject TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  title TEXT,
  text TEXT,
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS payment_requests (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  amount NUMERIC DEFAULT 0,
  status TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  amount NUMERIC DEFAULT 0,
  type TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS commission_ledger (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  from_teacher_id TEXT,
  amount NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS presence (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  teacher_id TEXT,
  group_id TEXT,
  date DATE,
  in_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  out_at TIMESTAMPTZ,
  active BOOLEAN DEFAULT false,
  method TEXT,
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS annual_reports (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  year INTEGER,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_transactions (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  student_id TEXT,
  amount NUMERIC DEFAULT 0,
  status TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS platform_expenses (
  id TEXT PRIMARY KEY,
  amount NUMERIC DEFAULT 0,
  category TEXT,
  note TEXT,
  date DATE,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  teacher_id TEXT,
  amount NUMERIC DEFAULT 0,
  date DATE,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  extra JSONB DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_students_teacher ON students(teacher_id);
CREATE INDEX IF NOT EXISTS idx_students_group ON students(group_id);
CREATE INDEX IF NOT EXISTS idx_attendance_group_date ON attendance(group_id, date);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
CREATE INDEX IF NOT EXISTS idx_messages_teacher ON messages(teacher_id);
CREATE INDEX IF NOT EXISTS idx_assignments_teacher ON assignments(teacher_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_presence_group_date ON presence(group_id, date);
CREATE INDEX IF NOT EXISTS idx_teachers_username ON teachers(username);
