import type { Database } from '@/db/database';
import * as playlists from '@/db/playlists';
import { readSetting, writeSetting } from '@/db/settings';
import * as sources from '@/db/sources';
import * as tracks from '@/db/tracks';
import type { Track, TrackEdit, TrackStatus } from '@/db/tracks';
import { EMPTY_LIBRARY, useLibrary } from '@/stores/libraryStore';

import { DEFAULT_SORT, type SortOrder } from './arrange';
import { Importer, type ImportPlatform, type ImportSummary } from './importer';
import type { Lyrics } from './lyrics';
import { LyricsFinder, type LyricsPlatform } from './LyricsFinder';

/** What the library needs from the device besides reading files. */
export interface LibraryPlatform extends ImportPlatform, LyricsPlatform {
  /** Deletes the actual files. Returns for each whether it is gone. */
  deleteFiles(uris: string[]): Promise<boolean[]>;
  deleteUnusedCovers(inUse: readonly string[]): void;
}

const SORT = 'library.sort';
const SORT_KEYS: readonly string[] = ['title', 'artist', 'added', 'duration', 'custom'];

/**
 * Everything the user can do to the library.
 *
 * Each command writes to the database first and then brings the store in line, so what is on screen
 * is always what a restart would show.
 */
export class LibraryController {
  /** Told after every change to songs, for the play queue. */
  onTracksChanged: () => void = () => {};
  /** Told when a song found by a scan turned out to be the moved file of an older one. */
  onTrackMerged: (from: number, to: number) => void = () => {};

  private readonly importer: Importer;
  private readonly lyrics: LyricsFinder;
  private running: AbortController | null = null;

  constructor(
    private readonly db: Database,
    private readonly platform: LibraryPlatform
  ) {
    this.lyrics = new LyricsFinder(platform);
    this.importer = new Importer(db, platform, {
      onProgress: (progress) => useLibrary.setState({ progress }),
      onTracksChanged: (ids) => this.refreshTracks(ids),
      onTrackMerged: (from, to) => {
        this.onTrackMerged(from, to);
        this.refreshTracks([from, to]);
      },
    });
  }

  load() {
    useLibrary.setState({
      ...EMPTY_LIBRARY,
      tracks: new Map(tracks.loadTracks(this.db).map((track) => [track.id, track])),
      sources: sources.loadSources(this.db),
      sort: this.readSort(),
    });
    this.refreshPlaylists();
  }

  getTrack(id: number): Track | undefined {
    return useLibrary.getState().tracks.get(id);
  }

  /** The lyrics of a song, or null if it has none or its file cannot be read. */
  async getLyrics(id: number): Promise<Lyrics | null> {
    const file = tracks.loadSongFile(this.db, id);
    return file ? this.lyrics.find(file) : null;
  }

  // Songs

  editTrack(id: number, edit: TrackEdit) {
    tracks.editTrack(this.db, id, edit);
    this.refreshTracks([id]);
  }

  /** What the file itself says, to go back to. */
  getFileTags(id: number) {
    return tracks.loadFileTags(this.db, id);
  }

  /** Stores a cover picked by the user and returns its path, for `editTrack` to use at once. */
  saveCover(image: Uint8Array): Promise<string | null> {
    return this.platform.saveCover(image);
  }

  /**
   * Hides or removes songs, or brings them back.
   *
   * Hidden songs leave "All songs" but stay in playlists. Removed ones leave both. Neither touches
   * the file, and a scan does not bring them back.
   */
  setStatus(ids: readonly number[], status: TrackStatus) {
    tracks.setTrackStatus(this.db, ids, status);
    this.refreshTracks(ids);
    this.refreshPlaylists();
  }

  /** Lists second copies as songs of their own. */
  keepDuplicates(ids: readonly number[]) {
    tracks.keepDuplicates(this.db, ids);
    this.refreshTracks(ids);
    this.refreshPlaylists();
  }

  /**
   * Deletes the files of songs for good. Only call after the user has confirmed exactly that.
   *
   * Where another copy of the file exists, the song stays and continues with the copy.
   */
  async deleteFiles(
    ids: readonly number[]
  ): Promise<{ deleted: number; stillHaveCopies: number; failed: number }> {
    const targets = ids.flatMap((id) => {
      const uri = this.getTrack(id)?.uri;
      return uri ? [{ id, uri }] : [];
    });
    const results = await this.platform.deleteFiles(targets.map((target) => target.uri));
    const gone = targets.filter((_, i) => results[i]).map((target) => target.id);
    const saved = tracks.forgetDeletedFiles(this.db, gone);
    this.afterFilesWent(gone, saved);
    return {
      deleted: gone.length,
      stillHaveCopies: saved.length,
      failed: targets.length - gone.length,
    };
  }

  /** Drops songs whose file is missing, together with their edits and places in playlists. */
  forgetMissing(ids: readonly number[]) {
    const missing = ids.filter((id) => this.getTrack(id)?.uri === null);
    tracks.deleteTracks(this.db, missing);
    this.refreshTracks(missing);
    this.refreshPlaylists();
  }

  recordPlay(id: number) {
    tracks.recordPlay(this.db, id);
    this.reloadTracks([id]);
  }

  setSort(sort: SortOrder) {
    writeSetting(this.db, SORT, JSON.stringify(sort));
    useLibrary.setState({ sort });
  }

  /** Saves the user's own order of the library and lists it that way. */
  saveOrder(ids: readonly number[]) {
    tracks.saveTrackOrder(this.db, ids);
    this.refreshTracks(ids);
    this.setSort({ by: 'custom', descending: false });
  }

  // Playlists

  createPlaylist(name: string, trackIds: readonly number[] = []): number {
    const id = this.db.transaction(() => {
      const created = playlists.createPlaylist(this.db, name.trim());
      playlists.addToPlaylist(this.db, created, trackIds);
      return created;
    });
    this.refreshPlaylists();
    return id;
  }

  renamePlaylist(id: number, name: string) {
    playlists.renamePlaylist(this.db, id, name.trim());
    this.refreshPlaylists();
  }

  deletePlaylist(id: number) {
    playlists.deletePlaylist(this.db, id);
    this.refreshPlaylists();
  }

  /** Returns how many of the songs were not in the playlist yet. */
  addToPlaylist(id: number, trackIds: readonly number[]): number {
    const added = playlists.addToPlaylist(this.db, id, trackIds);
    this.refreshPlaylists();
    return added;
  }

  removeFromPlaylist(id: number, trackIds: readonly number[]) {
    playlists.removeFromPlaylist(this.db, id, trackIds);
    this.refreshPlaylists();
  }

  /** Puts a playlist into this order. Songs that are not in it any more are added again. */
  setPlaylistTracks(id: number, trackIds: readonly number[]) {
    this.db.transaction(() => {
      playlists.addToPlaylist(this.db, id, trackIds);
      playlists.savePlaylistOrder(this.db, id, trackIds);
    });
    this.refreshPlaylists();
  }

  /** Likes or unlikes a song. */
  toggleLike(trackId: number) {
    const { liked, playlists: all } = useLibrary.getState();
    const likedSongs = all.find((playlist) => playlist.kind === 'liked')!;
    if (liked.has(trackId)) this.removeFromPlaylist(likedSongs.id, [trackId]);
    else this.addToPlaylist(likedSongs.id, [trackId]);
  }

  // Where songs come from

  /** Adds a folder or the media library of the device and scans it. */
  addSource(source: { kind: 'folder' | 'device'; uri: string; name: string }) {
    return this.run((signal) => {
      const added = sources.addSource(this.db, source);
      this.refreshSources();
      return this.importer.scan([added], signal);
    });
  }

  /** Copies single songs into the app. */
  importFiles(uris: readonly string[]) {
    return this.run((signal) => {
      const files = { kind: 'files', uri: 'app/songs', name: 'Imported files' } as const;
      return this.importer.importFiles(sources.addSource(this.db, files), uris, signal);
    });
  }

  rescan() {
    return this.run((signal) => this.importer.scan(sources.loadSources(this.db), signal));
  }

  /** Goes on with an import that was interrupted when the app was closed. */
  async resumeImport() {
    if (tracks.pendingTracks(this.db).length > 0) await this.run((signal) => this.importer.scan([], signal));
  }

  cancelImport() {
    this.running?.abort();
  }

  /** Songs that would leave the library together with a source. */
  countTracksOnlyIn(sourceId: number): number {
    return sources.tracksOnlyIn(this.db, sourceId).length;
  }

  /** Removes a source with its songs. Files stay, except for copies the app made itself. */
  removeSource(id: number) {
    const affected = sources.tracksIn(this.db, id);
    const copies = sources.copiesOf(this.db, id);
    const saved = sources.removeSource(this.db, id);
    this.afterFilesWent(affected, saved);
    for (const path of copies) this.platform.discardFile(path);
    this.cleanUp();
  }

  /** Deletes covers that belong to no song any more, for example after a file got a new one. */
  private cleanUp() {
    this.platform.deleteUnusedCovers(tracks.artworkInUse(this.db));
  }

  /** Runs one import at a time. Returns null if another one is running. */
  private async run(
    job: (signal: AbortSignal) => Promise<ImportSummary>
  ): Promise<ImportSummary | null> {
    if (this.running) return null;
    const running = new AbortController();
    this.running = running;
    this.lyrics.forget();
    try {
      const summary = await job(running.signal);
      useLibrary.setState({ lastImport: summary });
      return summary;
    } finally {
      this.running = null;
      useLibrary.setState({ progress: null });
      this.refreshPlaylists();
      this.refreshSources();
      this.cleanUp();
    }
  }

  private afterFilesWent(ids: readonly number[], saved: { id: number; copy: number }[]) {
    for (const { id, copy } of saved) this.onTrackMerged(copy, id);
    this.refreshTracks([...ids, ...saved.map(({ copy }) => copy)]);
    this.refreshPlaylists();
    this.refreshSources();
  }

  private refreshTracks(ids: readonly number[]) {
    if (ids.length === 0) return;
    this.reloadTracks(ids);
    this.onTracksChanged();
  }

  private reloadTracks(ids: readonly number[]) {
    const updated = new Map(useLibrary.getState().tracks);
    for (const id of ids) updated.delete(id);
    for (const track of tracks.loadTracksById(this.db, ids)) updated.set(track.id, track);
    useLibrary.setState({ tracks: updated });
  }

  private refreshPlaylists() {
    const loaded = playlists.loadPlaylists(this.db);
    useLibrary.setState({
      playlists: loaded,
      liked: new Set(loaded.find((playlist) => playlist.kind === 'liked')?.trackIds),
    });
  }

  private refreshSources() {
    useLibrary.setState({ sources: sources.loadSources(this.db) });
  }

  private readSort(): SortOrder {
    try {
      const saved = JSON.parse(readSetting(this.db, SORT) ?? 'null') as SortOrder | null;
      if (saved && SORT_KEYS.includes(saved.by)) {
        return { by: saved.by, descending: saved.descending === true };
      }
    } catch {
      // Then the default will do.
    }
    return DEFAULT_SORT;
  }
}
