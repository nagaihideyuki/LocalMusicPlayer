import type { Database } from './database';

export type Playlist = {
  id: number;
  kind: 'liked' | 'user';
  name: string;
  createdAt: number;
  /** In playlist order. */
  trackIds: number[];
};

export function loadPlaylists(db: Database): Playlist[] {
  const playlists = db.all<Omit<Playlist, 'trackIds'>>(
    `SELECT id, kind, name, created_at AS createdAt FROM playlists
     ORDER BY kind <> 'liked', created_at DESC, id DESC`
  );
  const byId = new Map(playlists.map((row) => [row.id, { ...row, trackIds: [] as number[] }]));
  // Removed songs keep their rows, so that restoring one also puts it back into its playlists.
  const entries = db.all<{ playlistId: number; trackId: number }>(
    `SELECT p.playlist_id AS playlistId, p.track_id AS trackId
     FROM playlist_tracks p JOIN tracks t ON t.id = p.track_id
     WHERE t.status <> 'removed'
     ORDER BY p.playlist_id, p.position`
  );
  for (const { playlistId, trackId } of entries) byId.get(playlistId)!.trackIds.push(trackId);
  return [...byId.values()];
}

export function createPlaylist(db: Database, name: string, now = Date.now()): number {
  return db.run('INSERT INTO playlists (name, created_at) VALUES (?, ?)', name, now).lastInsertRowId;
}

export function renamePlaylist(db: Database, id: number, name: string) {
  db.run(`UPDATE playlists SET name = ? WHERE id = ? AND kind = 'user'`, name, id);
}

export function deletePlaylist(db: Database, id: number) {
  db.run(`DELETE FROM playlists WHERE id = ? AND kind = 'user'`, id);
}

/**
 * Appends tracks. Those already in the playlist stay where they are. Returns how many were added.
 *
 * A selection or an "undo" can be older than the last change to the library, so tracks and playlists
 * that no longer exist are passed over.
 */
export function addToPlaylist(
  db: Database,
  playlistId: number,
  trackIds: readonly number[],
  now = Date.now()
): number {
  return db.transaction(() => {
    const { next } = db.get<{ next: number }>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next FROM playlist_tracks WHERE playlist_id = ?',
      playlistId
    )!;
    return db.run(
      `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at)
       SELECT p.id, t.id, ? + ids.key, ?
       FROM json_each(?) AS ids JOIN tracks t ON t.id = ids.value JOIN playlists p ON p.id = ?`,
      next,
      now,
      JSON.stringify(trackIds),
      playlistId
    ).changes;
  });
}

export function removeFromPlaylist(db: Database, playlistId: number, trackIds: readonly number[]) {
  db.run(
    `DELETE FROM playlist_tracks
     WHERE playlist_id = ? AND track_id IN (SELECT value FROM json_each(?))`,
    playlistId,
    JSON.stringify(trackIds)
  );
}

export function savePlaylistOrder(db: Database, playlistId: number, trackIds: readonly number[]) {
  db.run(
    `UPDATE playlist_tracks SET position = ids.key FROM json_each(?) AS ids
     WHERE playlist_tracks.playlist_id = ? AND playlist_tracks.track_id = ids.value`,
    JSON.stringify(trackIds),
    playlistId
  );
}
