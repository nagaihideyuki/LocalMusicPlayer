import type { Database } from './database';

/** Small values that survive a restart, such as the sort order and the saved queue. */
export function readSetting(db: Database, key: string): string | null {
  return db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? null;
}

export function writeSetting(db: Database, key: string, value: string) {
  db.run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    key,
    value
  );
}
