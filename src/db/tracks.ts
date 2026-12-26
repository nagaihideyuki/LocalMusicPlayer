import { guessFromFileName } from '@/library/fileName';
import { fold, sortKey } from '@/utils/text';

import type { Database } from './database';

export type TrackStatus = 'active' | 'hidden' | 'removed';

/** A song as the app shows it: what the user typed wins over what the file says. */
export type Track = {
  id: number;
  title: string;
  artist: string | null;
  album: string | null;
  /** Seconds, or null while unknown. */
  duration: number | null;
  /** Cover image, as a path inside the app's storage. */
  artwork: string | null;
  /** Where to open the file, or null when it is missing. */
  uri: string | null;
  fileName: string;
  folder: string;
  size: number | null;
  addedAt: number;
  position: number;
  status: TrackStatus;
  /** Set when this file is an exact copy of another one. */
  duplicateOf: number | null;
  tags: 'pending' | 'read' | 'failed';
  edited: boolean;
  playCount: number;
  lastPlayedAt: number | null;
  sortTitle: string;
  sortArtist: string;
  searchText: string;
};

/** A file reported by a scan. */
export type FoundFile = {
  /** Canonical location. The same file has the same key, whichever source reports it. */
  key: string;
  uri: string;
  name: string;
  folder: string;
  size?: number | null;
  modifiedAt?: number | null;
  duration?: number | null;
};

export type TrackTags = {
  title: string | null;
  artist: string | null;
  album: string | null;
  duration: number | null;
  artwork: string | null;
  size: number;
  fingerprint: string | null;
};

/** Undefined leaves a field as it is, null goes back to the file's own value. */
export type TrackEdit = {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  artwork?: string | null;
};

const TITLE = `COALESCE(NULLIF(t.edited_title, ''), t.title)`;
const ARTIST = `NULLIF(COALESCE(t.edited_artist, t.artist), '')`;
const ALBUM = `NULLIF(COALESCE(t.edited_album, t.album), '')`;

const HAS_FILE = 'EXISTS (SELECT 1 FROM track_files f WHERE f.track_id = t.id)';

// A folder is preferred over the media library because its access does not end when the user
// withdraws the audio permission.
const TRACK_URI = `
  SELECT f.uri FROM track_files f JOIN sources s ON s.id = f.source_id
  WHERE f.track_id = t.id ORDER BY s.kind = 'device', s.id LIMIT 1`;

const SELECT_TRACKS = `
  SELECT
    t.id, ${TITLE} AS title, ${ARTIST} AS artist, ${ALBUM} AS album, t.duration,
    NULLIF(COALESCE(t.edited_artwork, t.artwork), '') AS artwork,
    (${TRACK_URI}) AS uri,
    t.file_name AS fileName, t.folder, t.size, t.added_at AS addedAt,
    COALESCE(t.position, t.id) AS position, t.status, t.duplicate_of AS duplicateOf, t.tags,
    COALESCE(t.edited_title, t.edited_artist, t.edited_album, t.edited_artwork) IS NOT NULL AS edited,
    t.play_count AS playCount, t.last_played_at AS lastPlayedAt,
    t.sort_title AS sortTitle, t.sort_artist AS sortArtist, t.search_text AS searchText
  FROM tracks t`;

type TrackRow = Omit<Track, 'edited'> & { edited: number };

const toTrack = (row: TrackRow): Track => ({ ...row, edited: row.edited === 1 });

export function loadTracks(db: Database): Track[] {
  return db.all<TrackRow>(SELECT_TRACKS).map(toTrack);
}

export function loadTracksById(db: Database, ids: readonly number[]): Track[] {
  if (ids.length === 0) return [];
  return db
    .all<TrackRow>(`${SELECT_TRACKS} WHERE t.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids))
    .map(toTrack);
}

function keysFor(title: string, artist: string | null, album: string | null) {
  return [
    sortKey(title),
    sortKey(artist),
    fold([title, artist, album].filter(Boolean).join(' ')),
  ] as const;
}

/** Brings the sort and search columns in line with what is displayed. */
function refreshKeys(db: Database, id: number) {
  const row = db.get<Pick<Track, 'title' | 'artist' | 'album'>>(
    `SELECT ${TITLE} AS title, ${ARTIST} AS artist, ${ALBUM} AS album FROM tracks t WHERE t.id = ?`,
    id
  );
  if (!row) return;
  db.run(
    'UPDATE tracks SET sort_title = ?, sort_artist = ?, search_text = ? WHERE id = ?',
    ...keysFor(row.title, row.artist, row.album),
    id
  );
}

/**
 * Stores files reported by a scan. New files get a title from their file name at once, the tags are
 * read later. Returns the ids of tracks that are new and of known tracks that are back or changed.
 */
export function recordFoundFiles(
  db: Database,
  sourceId: number,
  scan: number,
  files: readonly FoundFile[],
  now = Date.now()
): { added: number[]; changed: number[] } {
  const added: number[] = [];
  const changed: number[] = [];

  db.transaction(() => {
    for (const file of files) {
      const known = db.get<{ id: number; size: number | null; modifiedAt: number | null; missing: number }>(
        `SELECT id, size, modified_at AS modifiedAt,
           NOT EXISTS (SELECT 1 FROM track_files WHERE track_id = tracks.id) AS missing
         FROM tracks WHERE file_key = ?`,
        file.key
      );
      const size = file.size ?? null;
      const modifiedAt = file.modifiedAt ?? null;
      let id: number;

      if (known) {
        id = known.id;
        const differs = (a: number | null, b: number | null) => a !== null && b !== null && a !== b;
        const rewritten = differs(known.size, size) || differs(known.modifiedAt, modifiedAt);
        db.run(
          `UPDATE tracks SET size = COALESCE(?, size), modified_at = COALESCE(?, modified_at),
             tags = CASE WHEN ? OR tags = 'failed' THEN 'pending' ELSE tags END
           WHERE id = ?`,
          size,
          modifiedAt,
          rewritten ? 1 : 0,
          id
        );
        if (rewritten || known.missing) changed.push(id);
      } else {
        const guess = guessFromFileName(file.name);
        id = db.run(
          `INSERT INTO tracks (file_key, file_name, folder, size, modified_at, duration, added_at,
             title, artist, sort_title, sort_artist, search_text)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          file.key,
          file.name,
          file.folder,
          size,
          modifiedAt,
          file.duration ?? null,
          now,
          guess.title,
          guess.artist,
          ...keysFor(guess.title, guess.artist, null)
        ).lastInsertRowId;
        added.push(id);
      }

      db.run(
        `INSERT INTO track_files (track_id, source_id, uri, scan) VALUES (?, ?, ?, ?)
         ON CONFLICT (track_id, source_id) DO UPDATE SET uri = excluded.uri, scan = excluded.scan`,
        id,
        sourceId,
        file.uri,
        scan
      );
    }
  });
  return { added, changed };
}

/** Call only after a complete scan: files of this source that it did not report are gone. */
export function forgetUnseenFiles(db: Database, sourceId: number, scan: number): number[] {
  return db.transaction(() => {
    const unseen = db.all<{ id: number }>(
      'SELECT track_id AS id FROM track_files WHERE source_id = ? AND scan <> ?',
      sourceId,
      scan
    );
    db.run('DELETE FROM track_files WHERE source_id = ? AND scan <> ?', sourceId, scan);
    return unseen.map((row) => row.id);
  });
}

/** Where the file of a song is. */
export type SongFile = {
  id: number;
  uri: string;
  fileName: string;
  /** Canonical location, which is a path where Android tells it. */
  key: string;
};

const SELECT_FILES = `
  SELECT t.id, t.file_name AS fileName, t.file_key AS key, (${TRACK_URI}) AS uri
  FROM tracks t WHERE ${HAS_FILE}`;

export function pendingTracks(db: Database): SongFile[] {
  return db.all(`${SELECT_FILES} AND t.tags = 'pending' ORDER BY t.id`);
}

export function loadSongFile(db: Database, id: number): SongFile | undefined {
  return db.get(`${SELECT_FILES} AND t.id = ?`, id);
}

/**
 * Stores what the file says. Fields without a tag fall back to the file name. Returns whether the
 * content is new, which is when the track has to be compared with the others.
 */
export function saveTags(db: Database, id: number, tags: TrackTags): boolean {
  return db.transaction(() => {
    const known = db.get<{ fileName: string; fingerprint: string | null }>(
      'SELECT file_name AS fileName, fingerprint FROM tracks WHERE id = ?',
      id
    );
    if (!known) return false;
    const guess = guessFromFileName(known.fileName);
    db.run(
      `UPDATE tracks SET title = ?, artist = ?, album = ?, duration = COALESCE(?, duration),
         artwork = ?, size = ?, fingerprint = ?, tags = 'read'
       WHERE id = ?`,
      tags.title ?? guess.title,
      // The guess is a pair: next to a real title tag it would often name the wrong artist.
      tags.artist ?? (tags.title ? null : guess.artist),
      tags.album,
      tags.duration,
      tags.artwork,
      tags.size,
      tags.fingerprint,
      id
    );
    refreshKeys(db, id);
    return tags.fingerprint !== null && tags.fingerprint !== known.fingerprint;
  });
}

export function markTagsFailed(db: Database, id: number) {
  db.run(`UPDATE tracks SET tags = 'failed' WHERE id = ?`, id);
}

export function requestTagRefresh(db: Database, id: number) {
  db.run(`UPDATE tracks SET tags = 'pending' WHERE id = ?`, id);
}

/**
 * Compares a track that was just read with the rest of the library.
 *
 * Same content as a missing track means the file was moved or renamed: the old track takes over the
 * new location, so playlists, likes and edits survive. Same content as a track that is still there
 * means there are two copies, of which the younger one is set aside.
 */
export function settleIdentity(
  db: Database,
  id: number
): { kind: 'unique' } | { kind: 'moved' | 'duplicate'; original: number; copy: number } {
  return db.transaction(() => {
    const twins = db.all<{ id: number; hasFile: number; duplicateOf: number | null }>(
      `SELECT t.id, ${HAS_FILE} AS hasFile, t.duplicate_of AS duplicateOf FROM tracks t
       WHERE t.id <> ?1 AND t.fingerprint = (SELECT fingerprint FROM tracks WHERE id = ?1)
       ORDER BY t.duplicate_of IS NOT NULL, t.id`,
      id
    );
    const missing = twins.find((twin) => !twin.hasFile);
    if (missing) {
      takeOverFile(db, missing.id, id);
      return { kind: 'moved', original: missing.id, copy: id };
    }

    const twin = twins.find((candidate) => candidate.duplicateOf === null);
    if (!twin) {
      db.run('UPDATE tracks SET duplicate_of = NULL WHERE id = ?', id);
      return { kind: 'unique' };
    }
    const original = Math.min(id, twin.id);
    const copy = Math.max(id, twin.id);
    db.run('UPDATE tracks SET duplicate_of = ? WHERE id = ? OR duplicate_of = ?', original, copy, copy);
    db.run('UPDATE tracks SET duplicate_of = NULL WHERE id = ?', original);
    return { kind: 'duplicate', original, copy };
  });
}

/** The track whose file has exactly this content, if the library has one. */
export function findByContent(db: Database, content: string | null): number | null {
  const row = db.get<{ id: number }>(
    `SELECT t.id FROM tracks t WHERE t.fingerprint = ? AND ${HAS_FILE}
     ORDER BY t.duplicate_of IS NOT NULL, t.id LIMIT 1`,
    content
  );
  return row?.id ?? null;
}

/** Lets `id` continue with the file of `from`, which disappears as a track of its own. */
function takeOverFile(db: Database, id: number, from: number) {
  const file = db.get<{ key: string; name: string; folder: string; size: number | null; modifiedAt: number | null }>(
    `SELECT file_key AS key, file_name AS name, folder, size, modified_at AS modifiedAt
     FROM tracks WHERE id = ?`,
    from
  )!;
  db.run('UPDATE OR IGNORE playlist_tracks SET track_id = ? WHERE track_id = ?', id, from);
  db.run('UPDATE play_history SET track_id = ? WHERE track_id = ?', id, from);
  db.run('UPDATE track_files SET track_id = ? WHERE track_id = ?', id, from);
  db.run('UPDATE tracks SET duplicate_of = ? WHERE duplicate_of = ?', id, from);
  db.run('DELETE FROM tracks WHERE id = ?', from);
  db.run(
    `UPDATE tracks SET file_key = ?, file_name = ?, folder = ?, size = ?, modified_at = ?,
       duplicate_of = NULLIF(duplicate_of, id)
     WHERE id = ?`,
    file.key,
    file.name,
    file.folder,
    file.size,
    file.modifiedAt,
    id
  );
}

/** When the file behind a track is gone but a known copy still exists, the track moves to it. */
export function fallBackToCopies(db: Database): { id: number; copy: number }[] {
  return db.transaction(() => {
    const pairs = db.all<{ id: number; copy: number }>(
      `SELECT t.id, MIN(c.id) AS copy FROM tracks t JOIN tracks c ON c.duplicate_of = t.id
       WHERE NOT ${HAS_FILE} AND EXISTS (SELECT 1 FROM track_files f WHERE f.track_id = c.id)
       GROUP BY t.id`
    );
    for (const { id, copy } of pairs) takeOverFile(db, id, copy);
    return pairs;
  });
}

/**
 * Lets go of tracks whose files are gone for good. Those with a copy elsewhere continue with it, and
 * keep their playlists, likes and edits. Returns the ones that continue.
 */
export function dropTracks(db: Database, ids: readonly number[]): { id: number; copy: number }[] {
  return db.transaction(() => {
    const dropped = new Set(ids);
    const saved = fallBackToCopies(db).filter(({ id }) => dropped.has(id));
    for (const { id } of saved) dropped.delete(id);
    deleteTracks(db, [...dropped]);
    return saved;
  });
}

/** Call after the files of these tracks were deleted. Returns the same as `dropTracks`. */
export function forgetDeletedFiles(db: Database, ids: readonly number[]) {
  return db.transaction(() => {
    db.run(
      'DELETE FROM track_files WHERE track_id IN (SELECT value FROM json_each(?))',
      JSON.stringify(ids)
    );
    return dropTracks(db, ids);
  });
}

export function editTrack(db: Database, id: number, edit: TrackEdit) {
  db.transaction(() => {
    const columns = { title: 'edited_title', artist: 'edited_artist', album: 'edited_album', artwork: 'edited_artwork' };
    for (const field of ['title', 'artist', 'album', 'artwork'] as const) {
      const value = edit[field];
      if (value !== undefined) db.run(`UPDATE tracks SET ${columns[field]} = ? WHERE id = ?`, value, id);
    }
    refreshKeys(db, id);
  });
}

/** What the file says, to compare with what the user typed. */
export function loadFileTags(db: Database, id: number): Pick<Track, 'title' | 'artist' | 'album' | 'artwork'> | undefined {
  return db.get('SELECT title, artist, album, artwork FROM tracks WHERE id = ?', id);
}

export function setTrackStatus(db: Database, ids: readonly number[], status: TrackStatus) {
  db.run(
    'UPDATE tracks SET status = ? WHERE id IN (SELECT value FROM json_each(?))',
    status,
    JSON.stringify(ids)
  );
}

/** Shows a second copy in the library as a song of its own. */
export function keepDuplicates(db: Database, ids: readonly number[]) {
  db.run(
    `UPDATE tracks SET duplicate_of = NULL, status = 'active'
     WHERE id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(ids)
  );
}

/** Deletes tracks with their playlist entries and history. Files are not touched. */
export function deleteTracks(db: Database, ids: readonly number[]) {
  db.run('DELETE FROM tracks WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(ids));
}

/** Saves a custom order. `ids` is the whole library as it should be listed. */
export function saveTrackOrder(db: Database, ids: readonly number[]) {
  db.run(
    'UPDATE tracks SET position = ids.key FROM json_each(?) AS ids WHERE tracks.id = ids.value',
    JSON.stringify(ids)
  );
}

export function recordPlay(db: Database, id: number, playedAt = Date.now()) {
  db.transaction(() => {
    const known = db.run(
      'UPDATE tracks SET play_count = play_count + 1, last_played_at = ? WHERE id = ?',
      playedAt,
      id
    );
    if (known.changes > 0) {
      db.run('INSERT INTO play_history (track_id, played_at) VALUES (?, ?)', id, playedAt);
    }
  });
}

/** Covers in use, so that others can be cleaned up. */
export function artworkInUse(db: Database): string[] {
  return db
    .all<{ artwork: string }>(
      `SELECT artwork FROM tracks WHERE artwork <> ''
       UNION SELECT edited_artwork FROM tracks WHERE edited_artwork <> ''`
    )
    .map((row) => row.artwork);
}
