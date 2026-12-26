import type { Database } from './database';

/**
 * Migrations in order. The position in this list is the schema version, so released entries must
 * never be changed: append a new one instead.
 */
const MIGRATIONS = [
  `
  -- Where songs come from.
  --   folder: a folder the user picked (Android), listed again on every scan
  --   device: everything in the Android media library
  --   files:  files copied into the app's own storage
  CREATE TABLE sources (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('folder', 'device', 'files')),
    uri TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    scanned_at INTEGER
  );

  -- AUTOINCREMENT, because a saved queue must never point to a different song after an id is freed.
  CREATE TABLE tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL,
    folder TEXT NOT NULL,
    size INTEGER,
    modified_at INTEGER,
    fingerprint TEXT,

    -- As read from the file, or taken from the file name when there are no tags.
    title TEXT NOT NULL,
    artist TEXT,
    album TEXT,
    duration REAL,
    artwork TEXT,

    -- What the user typed instead. NULL means not edited, '' means cleared.
    edited_title TEXT,
    edited_artist TEXT,
    edited_album TEXT,
    edited_artwork TEXT,

    -- Derived from what is displayed.
    sort_title TEXT NOT NULL,
    sort_artist TEXT NOT NULL,
    search_text TEXT NOT NULL,

    -- Place in the custom order. NULL until the user arranges the library, which sorts it last.
    position INTEGER,
    added_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'removed')),
    duplicate_of INTEGER REFERENCES tracks (id) ON DELETE SET NULL,
    tags TEXT NOT NULL DEFAULT 'pending' CHECK (tags IN ('pending', 'read', 'failed')),
    play_count INTEGER NOT NULL DEFAULT 0,
    last_played_at INTEGER
  );
  CREATE INDEX tracks_by_fingerprint ON tracks (fingerprint) WHERE fingerprint IS NOT NULL;
  CREATE INDEX tracks_by_original ON tracks (duplicate_of) WHERE duplicate_of IS NOT NULL;
  CREATE INDEX tracks_pending ON tracks (id) WHERE tags = 'pending';

  -- How to open the file of a track. One file can be reachable through several sources. A track
  -- without a row here is missing: no source has the file any more.
  CREATE TABLE track_files (
    track_id INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
    source_id INTEGER NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
    uri TEXT NOT NULL,
    scan INTEGER NOT NULL,
    PRIMARY KEY (track_id, source_id)
  ) WITHOUT ROWID;
  CREATE INDEX track_files_by_source ON track_files (source_id, scan);

  CREATE TABLE playlists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('liked', 'user')),
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX one_liked_playlist ON playlists (kind) WHERE kind = 'liked';

  CREATE TABLE playlist_tracks (
    playlist_id INTEGER NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
    track_id INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, track_id)
  ) WITHOUT ROWID;
  CREATE INDEX playlist_tracks_by_track ON playlist_tracks (track_id);

  CREATE TABLE play_history (
    id INTEGER PRIMARY KEY,
    track_id INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
    played_at INTEGER NOT NULL
  );
  CREATE INDEX play_history_by_track ON play_history (track_id, played_at);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;

  INSERT INTO playlists (kind, name, created_at) VALUES ('liked', 'Liked Songs', 0);
  `,
];

/** Prepares the connection and brings the tables up to date. */
export function migrate(db: Database) {
  // With WAL a commit does not wait for the disk. A crash of the app loses nothing, a power cut can
  // lose the last moments but never damages the file.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');

  const version = db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  if (version > MIGRATIONS.length) {
    throw new Error('This library was created by a newer version of the app.');
  }
  for (let next = version; next < MIGRATIONS.length; next++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[next]!);
      db.exec(`PRAGMA user_version = ${next + 1}`);
    });
  }
}
