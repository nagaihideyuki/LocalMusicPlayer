import type { SongFile } from '@/db/tracks';
import { decodeText } from '@/utils/text';

import { readLyrics, type AudioFile } from './audioFile';
import { parseLyrics, type Lyrics } from './lyrics';

/** What finding lyrics takes from the device. */
export interface LyricsPlatform {
  openFile(uri: string): AudioFile;
  /** Reads `song.lrc` next to `song.mp3`. Returns null if there is none or the app may not read it. */
  readLyricsFile(song: SongFile): Promise<Uint8Array | null>;
}

/** Songs whose lyrics stay in memory. */
const KEPT = 100;

/**
 * Finds the lyrics of songs, in their tags or in a file next to them. Lines with times win, wherever they
 * are. If neither or both have times, the tags do.
 */
export class LyricsFinder {
  /** What the tags say, so that a music file is read only once. */
  private readonly embedded = new Map<number, Promise<Lyrics | null>>();

  constructor(private readonly platform: LyricsPlatform) {}

  async find(song: SongFile): Promise<Lyrics | null> {
    let lyrics = this.embedded.get(song.id);
    if (!lyrics) {
      lyrics = this.readTags(song);
      this.embedded.set(song.id, lyrics);
      if (this.embedded.size > KEPT) this.embedded.delete(this.embedded.keys().next().value!);
      // A file that cannot be read now gets another chance the next time.
      lyrics.catch(() => this.embedded.delete(song.id));
    }
    const inTags = await lyrics.catch(() => null);
    if (inTags?.kind === 'synced') return inTags;
    const inFile = await this.readFile(song);
    return inFile?.kind === 'synced' ? inFile : (inTags ?? inFile);
  }

  /** Files may have changed. */
  forget() {
    this.embedded.clear();
  }

  private async readTags({ uri, fileName }: SongFile): Promise<Lyrics | null> {
    const file = this.platform.openFile(uri);
    try {
      return await readLyrics(file, fileName);
    } finally {
      file.close();
    }
  }

  /** Not remembered: the file is small, and a new or corrected one should show at once. */
  private async readFile(song: SongFile): Promise<Lyrics | null> {
    const bytes = await this.platform.readLyricsFile(song).catch(() => null);
    return bytes && parseLyrics(decodeText(bytes));
  }
}
