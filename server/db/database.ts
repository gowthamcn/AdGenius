import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

export interface UserRecord {
  id: number;
  name: string;
  email: string;
  created_at: string;
}

export interface MeetingRecord {
  id: number;
  title: string;
  meeting_date: string | null;
  meeting_type: string;
  description: string | null;
  original_transcript: string;
  summary: string | null;
  summary_json: string | null;
  analysis_status: 'pending' | 'analyzing' | 'completed' | 'failed';
  analysis_error: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface ParticipantRecord {
  id: number;
  meeting_id: number;
  name: string;
  email: string | null;
}

export interface DecisionRecord {
  id: number;
  meeting_id: number;
  description: string;
  context: string | null;
  responsible_party: string | null;
  evidence: string | null;
  confidence: number | null;
  evidence_type: string;
  created_at: string;
}

export interface ActionItemRecord {
  id: number;
  meeting_id: number;
  title: string;
  description: string | null;
  assigned_to: string | null;
  due_date: string | null;
  original_deadline_text: string | null;
  priority: 'High' | 'Medium' | 'Low';
  status: 'Pending' | 'In Progress' | 'Completed' | 'Blocked' | 'Needs Clarification';
  evidence: string | null;
  confidence: number | null;
  evidence_type: string;
  user_clarified: number;
  created_at: string;
  updated_at: string;
}

export interface ClarificationRecord {
  id: number;
  meeting_id: number;
  action_item_id: number | null;
  question: string;
  reason: string | null;
  missing_information: string;
  suggested_owner: string | null;
  suggested_deadline: string | null;
  answer: string | null;
  status: 'Unresolved' | 'Resolved' | 'Rejected';
  created_at: string;
  resolved_at: string | null;
}

export function resolveDatabasePath(): string {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) {
    return path.resolve(process.cwd(), 'meetmind.db');
  }
  if (raw === ':memory:') {
    return ':memory:';
  }
  const stripped = raw.startsWith('sqlite:///')
    ? raw.slice('sqlite:///'.length)
    : raw.startsWith('file:')
      ? raw.slice('file:'.length)
      : raw;
  return path.resolve(process.cwd(), stripped);
}

let dbInstance: DatabaseSync | null = null;

export function createDatabase(dbPath: string = resolveDatabasePath()): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      meeting_date TEXT,
      meeting_type TEXT NOT NULL DEFAULT 'General',
      description TEXT,
      original_transcript TEXT NOT NULL,
      summary TEXT,
      summary_json TEXT,
      analysis_status TEXT NOT NULL DEFAULT 'pending',
      analysis_error TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT,
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      context TEXT,
      responsible_party TEXT,
      evidence TEXT,
      confidence REAL,
      evidence_type TEXT NOT NULL DEFAULT 'explicit',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS action_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      assigned_to TEXT,
      due_date TEXT,
      original_deadline_text TEXT,
      priority TEXT NOT NULL DEFAULT 'Medium',
      status TEXT NOT NULL DEFAULT 'Pending',
      evidence TEXT,
      confidence REAL,
      evidence_type TEXT NOT NULL DEFAULT 'explicit',
      user_clarified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clarifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL,
      action_item_id INTEGER,
      question TEXT NOT NULL,
      reason TEXT,
      missing_information TEXT NOT NULL,
      suggested_owner TEXT,
      suggested_deadline TEXT,
      answer TEXT,
      status TEXT NOT NULL DEFAULT 'Unresolved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
      FOREIGN KEY (action_item_id) REFERENCES action_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_participants_meeting ON participants(meeting_id);
    CREATE INDEX IF NOT EXISTS idx_decisions_meeting ON decisions(meeting_id);
    CREATE INDEX IF NOT EXISTS idx_action_items_meeting ON action_items(meeting_id);
    CREATE INDEX IF NOT EXISTS idx_action_items_status ON action_items(status);
    CREATE INDEX IF NOT EXISTS idx_action_items_due_date ON action_items(due_date);
    CREATE INDEX IF NOT EXISTS idx_clarifications_meeting ON clarifications(meeting_id);
    CREATE INDEX IF NOT EXISTS idx_clarifications_status ON clarifications(status);
  `);

  // Seed default user and default app settings idempotently
  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email)
    VALUES (1, 'Workspace Lead', 'lead@meetmind.ai')
  `).run();

  db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value) VALUES
      ('default_priority', 'Medium'),
      ('date_format', 'YYYY-MM-DD')
  `).run();

  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = createDatabase();
  }
  return dbInstance;
}

export function setDbForTesting(db: DatabaseSync | null): void {
  dbInstance = db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors if connection closed
    }
    throw err;
  }
}
