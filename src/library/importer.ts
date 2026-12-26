import type { Database } from '@/db/database';
import { markScanned, type Source } from '@/db/sources';
import {
  fallBackToCopies,
  findByContent,
  forgetUnseenFiles,
  markTagsFailed,
  pendingTracks,
  recordFoundFiles,
  saveTags,
  setTrackStatus,
  settleIdentity,
  type FoundFile,
} from '@/db/tracks';
import { describeError } from '@/utils/format';

import { fingerprint, readTags, type AudioFile } from './audioFile';
import { isAudioFile } from './audioFormats';

/** The parts of an import that depend on the device. */
export interface ImportPlatform {
  /**
   * Reports all audio files of a source, in batches. Rejects unless the whole source could be read,
   * because files that are not reported count as gone.
   */
  listFiles(source: Source, report: (files: FoundFile[]) => void, signal: AbortSignal): Promise<void>;
  openFile(uri: string): AudioFile;
  /** Copies a picked file into the app. Returns where it is now and what it was called. */
  takeFile(uri: string): Promise<{ path: string; fileName: string }>;
  /** Deletes a copy made by `takeFile`. */
  discardFile(path: string): void;
  /** Stores a cover image and returns its path, or null when the image is unusable. */
  saveCover(image: Uint8Array): Promise<string | null>;
}

export type ImportProgress =
  | { phase: 'copying'; done: number; total: number }
  | { phase: 'listing'; sourceName: string; found: number }
  | { phase: 'reading'; done: number; total: number };

export type ImportSummary = {
  added: number;
  duplicates: number;
  moved: number;
  missing: number;
  unreadable: number;
  /** Folders or files that could not be read at all. */
  failures: { name: string; reason: string }[];
  cancelled: boolean;
};

const emptySummary = (): ImportSummary => ({
  added: 0,
  duplicates: 0,
  moved: 0,
  missing: 0,
  unreadable: 0,
  failures: [],
  cancelled: false,
});

export type ImportListener = {
  onProgress?(progress: ImportProgress): void;
  /** Tracks that were added, changed or merged away. Called at most a few times per second. */
  onTracksChanged?(ids: number[]): void;
  /** `from` turned out to be the moved file of `to` and no longer exists as a track of its own. */
  onTrackMerged?(from: number, to: number): void;
};

const READERS = 3;
const REPORT_INTERVAL = 600;

/**
 * Brings the library in line with the files on the device.
 *
 * It works in two steps. Listing is quick and makes every song visible and playable under its file
 * name. Reading tags is slow and goes on in the background: each result is saved at once, so an
 * interrupted import continues where it stopped.
 */
export class Importer {
  constructor(
    private readonly db: Database,
    private readonly platform: ImportPlatform,
    private readonly listener: ImportListener = {}
  ) {}

  async scan(sources: readonly Source[], signal: AbortSignal): Promise<ImportSummary> {
    // One time for all songs of a scan, so that "Date added" lists them by title.
    const now = Date.now();
    const summary = emptySummary();
    const added = new Set<number>();
    const missing = new Set<number>();

    for (const source of sources) {
      if (signal.aborted) break;
      // Imported files are the app's own copies. No one else can add or delete any.
      if (source.kind === 'files') continue;
      try {
        for (const id of await this.listSource(source, signal, added, now)) missing.add(id);
      } catch (error) {
        if (!signal.aborted) summary.failures.push({ name: source.name, reason: describeError(error) });
      }
    }
    await this.finish(summary, added, signal);
    summary.missing = this.stillMissing([...missing]);
    return summary;
  }

  /** Takes single files into the library. They are copied, so the originals may go away. */
  async importFiles(
    source: Source,
    uris: readonly string[],
    signal: AbortSignal
  ): Promise<ImportSummary> {
    const now = Date.now();
    const summary = emptySummary();
    const added = new Set<number>();
    const changes = new ChangeCollector((ids) => this.listener.onTracksChanged?.(ids));

    for (const [i, uri] of uris.entries()) {
      if (signal.aborted) break;
      this.listener.onProgress?.({ phase: 'copying', done: i, total: uris.length });
      try {
        const { path, fileName } = await this.platform.takeFile(uri);
        const known = await this.findKnownContent(path, fileName).catch((error) => {
          this.platform.discardFile(path);
          throw error;
        });
        if (known !== null) {
          this.platform.discardFile(path);
          // Picking a song that was hidden or removed is a request to have it back.
          setTrackStatus(this.db, [known], 'active');
          changes.add([known]);
          summary.duplicates++;
          continue;
        }
        const file = { key: `app/${path}`, uri: path, name: fileName, folder: source.name };
        const result = recordFoundFiles(this.db, source.id, 0, [file], now);
        for (const id of result.added) added.add(id);
        changes.add(result.added);
      } catch (error) {
        summary.failures.push({ name: `File ${i + 1}`, reason: describeError(error) });
      }
    }
    changes.flush();
    await this.finish(summary, added, signal);
    return summary;
  }

  /** The track that already has this content, if there is one. Rejects for anything but audio. */
  private async findKnownContent(path: string, fileName: string): Promise<number | null> {
    if (!isAudioFile(fileName)) throw new Error(`"${fileName}" is not a supported audio file.`);
    const file = this.platform.openFile(path);
    try {
      return findByContent(this.db, await fingerprint(file));
    } finally {
      file.close();
    }
  }

  /** Reads what is pending and completes the summary. */
  private async finish(summary: ImportSummary, added: Set<number>, signal: AbortSignal) {
    for (const [id, result] of await this.readPendingTags(signal)) {
      if (result === 'duplicate' && added.has(id)) summary.duplicates++;
      if (result === 'moved') summary.moved++;
      if (result === 'unreadable') summary.unreadable++;
      if (result === 'moved' || result === 'duplicate') added.delete(id);
    }
    summary.added = added.size;
    summary.cancelled = signal.aborted;
  }

  /** Lists one source and returns the tracks whose file is no longer there. */
  private async listSource(source: Source, signal: AbortSignal, added: Set<number>, now: number) {
    const { scan } = this.db.get<{ scan: number }>(
      'SELECT COALESCE(MAX(scan), 0) + 1 AS scan FROM track_files'
    )!;
    const changes = new ChangeCollector((ids) => this.listener.onTracksChanged?.(ids));
    let found = 0;
    this.listener.onProgress?.({ phase: 'listing', sourceName: source.name, found });

    try {
      await this.platform.listFiles(
        source,
        (files) => {
          if (signal.aborted || files.length === 0) return;
          const result = recordFoundFiles(this.db, source.id, scan, files, now);
          for (const id of result.added) added.add(id);
          changes.add([...result.added, ...result.changed]);
          found += files.length;
          this.listener.onProgress?.({ phase: 'listing', sourceName: source.name, found });
        },
        signal
      );
      if (signal.aborted) return [];

      const gone = forgetUnseenFiles(this.db, source.id, scan);
      const replaced = fallBackToCopies(this.db);
      for (const { id, copy } of replaced) this.listener.onTrackMerged?.(copy, id);
      changes.add([...gone, ...replaced.flatMap(({ id, copy }) => [id, copy])]);
      markScanned(this.db, source.id);
      return gone;
    } finally {
      changes.flush();
    }
  }

  private stillMissing(ids: number[]): number {
    return this.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM tracks t
       WHERE t.id IN (SELECT value FROM json_each(?)) AND t.duplicate_of IS NULL
         AND NOT EXISTS (SELECT 1 FROM track_files f WHERE f.track_id = t.id)`,
      JSON.stringify(ids)
    )!.n;
  }

  /** Reads the tags of all tracks that still need it, also those left over from an earlier run. */
  async readPendingTags(signal: AbortSignal) {
    const results = new Map<number, 'read' | 'duplicate' | 'moved' | 'unreadable'>();
    const pending = pendingTracks(this.db);
    if (pending.length === 0) return results;

    const changes = new ChangeCollector((ids) => {
      this.listener.onTracksChanged?.(ids);
      this.listener.onProgress?.({ phase: 'reading', done: results.size, total: pending.length });
    });
    this.listener.onProgress?.({ phase: 'reading', done: 0, total: pending.length });

    let next = 0;
    const reader = async () => {
      while (next < pending.length && !signal.aborted) {
        const track = pending[next++]!;
        const outcome = await this.readTrack(track);
        results.set(track.id, outcome === 'unreadable' ? 'unreadable' : 'read');
        const identity =
          outcome === 'new content' ? settleIdentity(this.db, track.id) : { kind: 'unique' as const };
        if (identity.kind === 'unique') {
          changes.add([track.id]);
        } else {
          results.set(identity.copy, identity.kind);
          if (identity.kind === 'moved') this.listener.onTrackMerged?.(identity.copy, identity.original);
          changes.add([identity.original, identity.copy]);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: READERS }, reader));
    } finally {
      changes.flush();
    }
    return results;
  }

  private async readTrack(track: {
    id: number;
    uri: string;
    fileName: string;
  }): Promise<'new content' | 'known content' | 'unreadable'> {
    let file: AudioFile;
    try {
      file = this.platform.openFile(track.uri);
    } catch {
      markTagsFailed(this.db, track.id);
      return 'unreadable';
    }
    try {
      const content = await fingerprint(file);
      const tags = await readTags(file, track.fileName).catch(() => null);
      const artwork = tags?.cover ? await this.platform.saveCover(tags.cover).catch(() => null) : null;
      const isNew = saveTags(this.db, track.id, {
        title: tags?.title ?? null,
        artist: tags?.artist ?? null,
        album: tags?.album ?? null,
        duration: tags?.duration ?? null,
        artwork,
        size: file.size,
        fingerprint: content,
      });
      if (!tags) {
        markTagsFailed(this.db, track.id);
        return 'unreadable';
      }
      return isNew ? 'new content' : 'known content';
    } catch {
      markTagsFailed(this.db, track.id);
      return 'unreadable';
    } finally {
      file.close();
    }
  }
}

/** Collects changed tracks, so that the interface updates now and then and not for every file. */
class ChangeCollector {
  private ids = new Set<number>();
  private last = Date.now();

  constructor(private readonly report: (ids: number[]) => void) {}

  add(ids: readonly number[]) {
    for (const id of ids) this.ids.add(id);
    // No timer: Android stops JavaScript timers while the app is in the background.
    if (Date.now() - this.last >= REPORT_INTERVAL) this.flush();
  }

  flush() {
    this.last = Date.now();
    if (this.ids.size === 0) return;
    const ids = [...this.ids];
    this.ids = new Set();
    this.report(ids);
  }
}
