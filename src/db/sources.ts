import type { Database } from './database';
import { dropTracks } from './tracks';

export type SourceKind = 'folder' | 'device' | 'files';

export type Source = {
  id: number;
  kind: SourceKind;
  uri: string;
  name: string;
  addedAt: number;
  scannedAt: number | null;
  trackCount: number;
};

export function loadSources(db: Database): Source[] {
  return db.all<Source>(
    `SELECT s.id, s.kind, s.uri, s.name, s.added_at AS addedAt, s.scanned_at AS scannedAt,
       (SELECT COUNT(*) FROM track_files f WHERE f.source_id = s.id) AS trackCount
     FROM sources s ORDER BY s.id`
  );
}

/** Adds a source, or returns the existing one with the same address. */
export function addSource(
  db: Database,
  source: Pick<Source, 'kind' | 'uri' | 'name'>,
  now = Date.now()
): Source {
  db.run(
    'INSERT OR IGNORE INTO sources (kind, uri, name, added_at) VALUES (?, ?, ?, ?)',
    source.kind,
    source.uri,
    source.name,
    now
  );
  return loadSources(db).find((known) => known.uri === source.uri)!;
}

export function markScanned(db: Database, id: number, now = Date.now()) {
  db.run('UPDATE sources SET scanned_at = ? WHERE id = ?', now, id);
}

export function tracksIn(db: Database, sourceId: number): number[] {
  return db
    .all<{ id: number }>('SELECT track_id AS id FROM track_files WHERE source_id = ?', sourceId)
    .map((row) => row.id);
}

/** Tracks that only this source knows. They leave the library together with it. */
export function tracksOnlyIn(db: Database, sourceId: number): number[] {
  return db
    .all<{ id: number }>(
      `SELECT f.track_id AS id FROM track_files f
       WHERE f.source_id = ? AND NOT EXISTS (
         SELECT 1 FROM track_files other
         WHERE other.track_id = f.track_id AND other.source_id <> f.source_id
       )`,
      sourceId
    )
    .map((row) => row.id);
}

/** Paths of the files in the app's own storage that belong to a source. */
export function copiesOf(db: Database, sourceId: number): string[] {
  return db
    .all<{ uri: string }>(
      `SELECT f.uri FROM track_files f JOIN sources s ON s.id = f.source_id
       WHERE s.id = ? AND s.kind = 'files'`,
      sourceId
    )
    .map((row) => row.uri);
}

/** Removes a source with the tracks that only it had. Returns those that continue with a copy. */
export function removeSource(db: Database, id: number): { id: number; copy: number }[] {
  return db.transaction(() => {
    const only = tracksOnlyIn(db, id);
    db.run('DELETE FROM sources WHERE id = ?', id);
    return dropTracks(db, only);
  });
}
