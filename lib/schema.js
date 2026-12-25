// Database tables. Every statement is safe to run again, so new versions of the app
// can append statements here and existing data stays put.
export const SCHEMA_VERSION = 2;

export const DDL = `
CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS ui_texts (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (key text PRIMARY KEY, n int NOT NULL DEFAULT 0, reset_at timestamptz NOT NULL);

CREATE TABLE IF NOT EXISTS semesters (
  id serial PRIMARY KEY, number int NOT NULL UNIQUE, title text NOT NULL,
  start_date text, end_date text,
  core_count int NOT NULL DEFAULT 6, major_count int NOT NULL DEFAULT 0, minor_count int NOT NULL DEFAULT 0,
  is_open boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS tracks (id serial PRIMARY KEY, name text NOT NULL, sort int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS courses (
  id serial PRIMARY KEY, semester_id int NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'core', track_id int REFERENCES tracks(id) ON DELETE SET NULL,
  code text NOT NULL DEFAULT '', short text NOT NULL DEFAULT '', title text NOT NULL, color text NOT NULL DEFAULT 'green',
  credit text NOT NULL DEFAULT '', instructor text NOT NULL DEFAULT '', instructor_contact text NOT NULL DEFAULT '',
  room text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '', marking text NOT NULL DEFAULT '', link text NOT NULL DEFAULT '',
  custom jsonb NOT NULL DEFAULT '{}', sample boolean NOT NULL DEFAULT false, sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, name text NOT NULL, nickname text NOT NULL, class_id text NOT NULL, class_key text NOT NULL UNIQUE,
  password_hash text NOT NULL, role text NOT NULL DEFAULT 'student', cr_semesters jsonb NOT NULL DEFAULT '[]',
  semester_id int REFERENCES semesters(id) ON DELETE SET NULL, major_track_id int REFERENCES tracks(id) ON DELETE SET NULL, minor_track_id int REFERENCES tracks(id) ON DELETE SET NULL,
  disabled boolean NOT NULL DEFAULT false, prefs jsonb NOT NULL DEFAULT '{}', study jsonb, plan_sig text, plan_missed jsonb NOT NULL DEFAULT '[]',
  cal_token text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), last_seen timestamptz
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, unlocked_until timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_semesters (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, semester_id int NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, semester_id)
);
CREATE TABLE IF NOT EXISTS enrollments (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, semester_id int NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE, role text NOT NULL, UNIQUE (user_id, course_id)
);
CREATE TABLE IF NOT EXISTS tags (
  id serial PRIMARY KEY, owner_id int REFERENCES users(id) ON DELETE CASCADE, name text NOT NULL, color text NOT NULL DEFAULT 'grey',
  kind text NOT NULL DEFAULT 'other', remind_days jsonb NOT NULL DEFAULT '[]', sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chapters (
  id serial PRIMARY KEY, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE, title text NOT NULL, topics text NOT NULL DEFAULT '', sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS books (
  id serial PRIMARY KEY, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE, title text NOT NULL, author text NOT NULL DEFAULT '',
  edition text NOT NULL DEFAULT '', link text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', main boolean NOT NULL DEFAULT false, sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS routine_items (
  id serial PRIMARY KEY, owner_id int REFERENCES users(id) ON DELETE CASCADE, semester_id int REFERENCES semesters(id) ON DELETE CASCADE,
  course_id int REFERENCES courses(id) ON DELETE CASCADE, tag_id int REFERENCES tags(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '', repeat text NOT NULL DEFAULT 'once', weekday int, date text, start_time text, end_time text,
  room text NOT NULL DEFAULT '', details text NOT NULL DEFAULT '', marks text NOT NULL DEFAULT '', link text NOT NULL DEFAULT '',
  chapter_ids jsonb NOT NULL DEFAULT '[]', custom jsonb NOT NULL DEFAULT '{}',
  from_date text, until_date text, created_on text NOT NULL, cancelled boolean NOT NULL DEFAULT false,
  created_by int REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS routine_items_sem ON routine_items (semester_id);
CREATE INDEX IF NOT EXISTS routine_items_owner ON routine_items (owner_id);
CREATE TABLE IF NOT EXISTS item_exceptions (
  id serial PRIMARY KEY, item_id int NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE, date text NOT NULL, action text NOT NULL,
  new_date text, new_start text, new_end text, new_room text, note text NOT NULL DEFAULT '', UNIQUE (item_id, date)
);
CREATE TABLE IF NOT EXISTS holidays (
  id serial PRIMARY KEY, semester_id int REFERENCES semesters(id) ON DELETE CASCADE, from_date text NOT NULL, until_date text, title text NOT NULL
);
CREATE TABLE IF NOT EXISTS class_logs (
  id serial PRIMARY KEY, item_id int NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE, date text NOT NULL, topic text NOT NULL DEFAULT '',
  chapter_id int REFERENCES chapters(id) ON DELETE SET NULL, by_user int REFERENCES users(id) ON DELETE SET NULL, UNIQUE (item_id, date)
);
CREATE TABLE IF NOT EXISTS class_notes (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, item_id int NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE,
  date text NOT NULL, body text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, item_id, date)
);
CREATE TABLE IF NOT EXISTS results (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, item_id int NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE,
  date text NOT NULL, done boolean NOT NULL DEFAULT false, marks text NOT NULL DEFAULT '', UNIQUE (user_id, item_id, date)
);
CREATE TABLE IF NOT EXISTS chapter_progress (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, chapter_id int NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  percent int NOT NULL DEFAULT 0, UNIQUE (user_id, chapter_id)
);
CREATE TABLE IF NOT EXISTS todos (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, title text NOT NULL, note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'todo', due_date text, course_id int REFERENCES courses(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz
);
CREATE INDEX IF NOT EXISTS todos_user ON todos (user_id);
CREATE TABLE IF NOT EXISTS study_sessions (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, date text NOT NULL, start_time text, end_time text,
  title text NOT NULL, course_id int REFERENCES courses(id) ON DELETE SET NULL, item_id int REFERENCES routine_items(id) ON DELETE CASCADE, item_date text,
  kind text NOT NULL DEFAULT 'own', rule_key text, auto boolean NOT NULL DEFAULT false, edited boolean NOT NULL DEFAULT false,
  done boolean NOT NULL DEFAULT false, skipped boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS study_sessions_user ON study_sessions (user_id, date);
CREATE TABLE IF NOT EXISTS pages (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id int REFERENCES courses(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, type text NOT NULL, title text NOT NULL, body text NOT NULL DEFAULT '',
  item_id int REFERENCES routine_items(id) ON DELETE CASCADE, item_date text, dedupe text, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, dedupe)
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS push_subs (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint text NOT NULL UNIQUE, keys jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS form_fields (
  id serial PRIMARY KEY, form text NOT NULL DEFAULT 'routine', label text NOT NULL, type text NOT NULL DEFAULT 'text', placeholder text NOT NULL DEFAULT '',
  tooltip text NOT NULL DEFAULT '', options jsonb NOT NULL DEFAULT '[]', required boolean NOT NULL DEFAULT false, tag_ids jsonb NOT NULL DEFAULT '[]', sort int NOT NULL DEFAULT 0
);

-- ---- version 2 ----
ALTER TABLE courses ADD COLUMN IF NOT EXISTS study_type text NOT NULL DEFAULT 'theory';
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS finals_from text;
ALTER TABLE semesters ADD COLUMN IF NOT EXISTS finals_until text;
ALTER TABLE tags ADD COLUMN IF NOT EXISTS groupable boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS course_prefs (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  study_type text NOT NULL DEFAULT 'theory', read_share int NOT NULL DEFAULT 50, UNIQUE (user_id, course_id)
);
CREATE TABLE IF NOT EXISTS groups (
  id serial PRIMARY KEY, semester_id int NOT NULL REFERENCES semesters(id) ON DELETE CASCADE, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  item_id int REFERENCES routine_items(id) ON DELETE SET NULL, number int NOT NULL, name text NOT NULL DEFAULT '', leader_id int REFERENCES users(id) ON DELETE SET NULL,
  max_size int NOT NULL DEFAULT 5, chat_days int NOT NULL DEFAULT 7, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS groups_course ON groups (course_id);
CREATE TABLE IF NOT EXISTS group_members (
  id serial PRIMARY KEY, group_id int NOT NULL REFERENCES groups(id) ON DELETE CASCADE, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'member', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (group_id, user_id)
);
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS all_courses boolean NOT NULL DEFAULT false;
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS syllabus text NOT NULL DEFAULT '';
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS group_work boolean NOT NULL DEFAULT false;
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS group_size int;
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS prep boolean NOT NULL DEFAULT false;
ALTER TABLE routine_items ADD COLUMN IF NOT EXISTS group_id int REFERENCES groups(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX IF NOT EXISTS routine_items_group ON routine_items (group_id);
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS read_min int NOT NULL DEFAULT 0;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS math_min int NOT NULL DEFAULT 0;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS read_done boolean NOT NULL DEFAULT false;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS math_done boolean NOT NULL DEFAULT false;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS topics jsonb NOT NULL DEFAULT '[]';
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS carry boolean NOT NULL DEFAULT false;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS missed text;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS notify boolean NOT NULL DEFAULT true;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS spent int NOT NULL DEFAULT 0;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS pushed boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS study_carry (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id int REFERENCES courses(id) ON DELETE CASCADE,
  item_id int REFERENCES routine_items(id) ON DELETE CASCADE, item_date text, minutes int NOT NULL, from_date text NOT NULL, days int NOT NULL DEFAULT 3, title text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS study_carry_user ON study_carry (user_id);
CREATE TABLE IF NOT EXISTS study_journal (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, session_id int REFERENCES study_sessions(id) ON DELETE SET NULL,
  course_id int REFERENCES courses(id) ON DELETE SET NULL, date text NOT NULL, title text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '', spent int NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS study_journal_user ON study_journal (user_id, date DESC);
CREATE TABLE IF NOT EXISTS files (
  id serial PRIMARY KEY, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE, owner_id int REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL, url text NOT NULL, note text NOT NULL DEFAULT '', added_by int REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS files_course ON files (course_id);
CREATE TABLE IF NOT EXISTS announcements (
  id serial PRIMARY KEY, semester_id int REFERENCES semesters(id) ON DELETE CASCADE, course_id int REFERENCES courses(id) ON DELETE CASCADE, title text NOT NULL, body text NOT NULL DEFAULT '',
  links jsonb NOT NULL DEFAULT '[]', pinned boolean NOT NULL DEFAULT false, created_by int REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link text;
CREATE TABLE IF NOT EXISTS chat_links (
  id serial PRIMARY KEY, from_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, to_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending', blocked_by int, changed_at timestamptz NOT NULL DEFAULT now(), UNIQUE (from_id, to_id)
);
-- Letters waiting to be picked up: one row per receiver, deleted as soon as that person's device has it.
CREATE TABLE IF NOT EXISTS chat_outbox (
  id serial PRIMARY KEY, uid text NOT NULL, to_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, from_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id int REFERENCES groups(id) ON DELETE CASCADE, body text NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, UNIQUE (uid, to_id)
);
CREATE INDEX IF NOT EXISTS chat_outbox_to ON chat_outbox (to_id);
`;

// Small data changes that go with a new version. Runs once, when an older database is opened.
export async function upgrade(q, from) {
  if (from < 2) {
    await q("UPDATE tags SET groupable=true WHERE owner_id IS NULL AND name IN ('Assignment','Term Paper','Presentation')");
    await q("INSERT INTO tags (name,color,kind,sort) SELECT 'Group','indigo','other',99 WHERE NOT EXISTS (SELECT 1 FROM tags WHERE owner_id IS NULL AND lower(name)='group')");
  }
}

// Tables the SuperUser can open in the Database section, in an order that is safe to restore.
export const TABLES = ['app_settings', 'ui_texts', 'semesters', 'tracks', 'courses', 'users', 'user_semesters', 'enrollments', 'tags', 'chapters', 'books', 'routine_items', 'item_exceptions', 'holidays', 'course_prefs', 'groups', 'group_members', 'class_logs', 'class_notes', 'results', 'chapter_progress', 'todos', 'study_sessions', 'study_carry', 'study_journal', 'files', 'announcements', 'chat_links', 'pages', 'notifications', 'push_subs', 'form_fields'];

export const DEFAULT_SETTINGS = {
  app_name: 'Khata',
  timezone: 'Asia/Dhaka',
  week_start: 0,
  signup_open: true,
  join_code: '',
  form_rules: {},
};

export async function seed(q) {
  for (let n = 1; n <= 8; n++) {
    const core = n <= 2 ? 5 : n <= 4 ? 6 : 3;
    await q('INSERT INTO semesters (number,title,core_count,major_count,minor_count) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (number) DO NOTHING', [n, `Semester ${n}`, core, n > 4 ? 2 : 0, n > 4 ? 1 : 0]);
  }
  const tags = [
    ['Class', 'green', 'class', []], ['CT', 'orange', 'exam', [3, 1]], ['Quiz', 'yellow', 'exam', [2, 1]], ['Mid', 'pink', 'exam', [7, 3, 1]],
    ['Presentation', 'blue', 'exam', [5, 2, 1]], ['Assignment', 'teal', 'deadline', [4, 2, 1]], ['Term Paper', 'purple', 'deadline', [14, 7, 3, 1]],
    ['Final', 'red', 'exam', [14, 7, 3, 1]], ['Viva', 'brown', 'exam', [3, 1]],
  ];
  for (const [i, t] of tags.entries()) await q('INSERT INTO tags (name,color,kind,remind_days,sort) VALUES ($1,$2,$3,$4,$5)', [t[0], t[1], t[2], JSON.stringify(t[3]), i]);
  for (const [i, n] of ['Finance', 'Marketing', 'Accounting', 'Management Information Systems', 'Human Resource Management'].entries()) await q('INSERT INTO tracks (name,sort) VALUES ($1,$2)', [n, i]);
}
