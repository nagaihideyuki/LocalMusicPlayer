import {
  LyricsContentType,
  lyricsToLrc,
  parseFromTokenizer,
  selectCover,
  TimestampFormat,
  type IAudioMetadata,
  type ILyricsTag,
  type IOptions,
} from 'music-metadata';
import {
  AbstractRandomAccessTokenizer,
  EndOfStreamError,
  ReadAheadTokenizer,
  type INormalizedReadChunkOptions,
} from 'strtok3';

import { repairLatin } from '@/utils/text';

import { parseLyrics, type Lyrics } from './lyrics';

/** An opened file. The app reads through expo-file-system, tests through Node. */
export interface AudioFile {
  readonly size: number;
  /** Reads up to `length` bytes and fewer only at the end of the file. */
  read(position: number, length: number): Promise<Uint8Array>;
  close(): void;
}

export type FileTags = {
  title: string | null;
  artist: string | null;
  album: string | null;
  duration: number | null;
  cover: Uint8Array | null;
};

class AudioFileTokenizer extends AbstractRandomAccessTokenizer {
  readonly fileInfo;

  constructor(
    private readonly file: AudioFile,
    path: string
  ) {
    super();
    this.fileInfo = { size: file.size, path };
  }

  protected async readAt(target: Uint8Array, options: INormalizedReadChunkOptions) {
    const bytes = await this.file.read(options.position, options.length);
    if (bytes.length < options.length && !options.mayBeLess) throw new EndOfStreamError();
    target.set(bytes);
    return bytes.length;
  }
}

/** What rippers write when they do not know better. */
const PLACEHOLDER = /^<?\s*unknown(?: artist| album| title)?\s*>?$/i;

function clean(text: string | undefined): string | null {
  const trimmed = text?.replace(/\0/g, '').trim();
  return trimmed && !PLACEHOLDER.test(trimmed) ? trimmed : null;
}

function parse(file: AudioFile, fileName: string, options?: IOptions): Promise<IAudioMetadata> {
  // Tags are a handful of small reads, usually close together. Reading ahead saves most round trips
  // to native code.
  const tokenizer = new ReadAheadTokenizer(new AudioFileTokenizer(file, fileName));
  return parseFromTokenizer(tokenizer, {
    // By default "AC/DC" would become two artists.
    id3v23Separator: '',
    skipPostHeaders: true,
    ...options,
  });
}

/** Reads the embedded tags. Rejects when the file is damaged or not audio. */
export async function readTags(file: AudioFile, fileName: string): Promise<FileTags> {
  const { common, format } = await parse(file, fileName);
  let { duration } = format;
  // Ogg files tell their length on the last page, and some MP3 files not at all: their frames have to
  // be counted, which takes reading the whole file.
  if (!duration) ({ duration } = (await parse(file, fileName, { duration: true })).format);
  // The MP3 parser accepts anything and simply finds no sound in it.
  if (!duration && !format.sampleRate) throw new Error('No audio was found in this file.');
  return {
    title: clean(common.title),
    artist: clean(common.artist) ?? clean(common.albumArtist),
    album: clean(common.album),
    duration: duration !== undefined && Number.isFinite(duration) && duration > 0 ? duration : null,
    cover: selectCover(common.picture)?.data ?? null,
  };
}

/** Tags with lyrics in MP3 (`USLT`, `ULT`, `TXXX`), M4A (`©lyr`) and other files. */
const LYRICS = /^(?:USLT|ULT|©lyr|(?:TXXX:)?(?:(?:UN)?SYNCED[ _]?)?LYRICS)$/i;

/** Turns the frame `SYLT`, which has a time for each line, word or syllable, into LRC text. */
function syncedText(tag: ILyricsTag, sampleRate = 44_100): string {
  // The same frame can also hold chords, events or trivia.
  if (tag.contentType > LyricsContentType.text) return '';
  const isInFrames = tag.timeStampFormat === TimestampFormat.mpegFrameNumber;
  const samples = sampleRate < 32_000 ? 576 : 1152;
  const unit = isInFrames ? (samples / sampleRate) * 1000 : 1;
  const syncText = tag.syncText.map(({ text, timestamp }) => ({
    text: repairLatin(text),
    timestamp: timestamp === undefined ? undefined : Math.round(timestamp * unit),
  }));
  return (
    lyricsToLrc({ ...tag, timeStampFormat: TimestampFormat.milliseconds, syncText }) ??
    syncText.map(({ text }) => text).join('\n')
  );
}

/**
 * Reads the embedded lyrics, or returns null if there are none. Of several, those with times win.
 *
 * It starts from the raw tags. The lyrics that music-metadata makes of them have lost `[offset:]`, and
 * times counted in MPEG frames are left as they are.
 */
export async function readLyrics(file: AudioFile, fileName: string): Promise<Lyrics | null> {
  const { native, format } = await parse(file, fileName, { skipPostHeaders: false, skipCovers: true });
  const found = Object.values(native)
    .flat()
    .map(({ id, value }) => {
      if (id === 'SYLT') return parseLyrics(syncedText(value as ILyricsTag, format.sampleRate));
      if (!LYRICS.test(id)) return null;
      const text = typeof value === 'string' ? value : (value as { text?: unknown } | null)?.text;
      return typeof text === 'string' ? parseLyrics(repairLatin(text)) : null;
    })
    .filter((lyrics) => lyrics !== null);
  const longest = (kind: Lyrics['kind']) =>
    found.filter((lyrics) => lyrics.kind === kind).sort((a, b) => b.lines.length - a.lines.length)[0];
  return longest('synced') ?? longest('plain') ?? null;
}

/** Looked up once here, because the loop below runs for every sampled byte of the library. */
const { imul } = Math;

/** A 53-bit hash (cyrb53), written for speed and not for security. */
function hash(chunks: readonly Uint8Array[]): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      a = imul(a ^ chunk[i]!, 2654435761);
      b = imul(b ^ chunk[i]!, 1597334677);
    }
  }
  a = imul(a ^ (a >>> 16), 2246822507) ^ imul(b ^ (b >>> 13), 3266489909);
  b = imul(b ^ (b >>> 16), 2246822507) ^ imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const SAMPLE = 4096;

/**
 * Identifies the content of a file without reading all of it: its size and four samples. Files too
 * small to hold music are not compared.
 */
export async function fingerprint(file: AudioFile): Promise<string | null> {
  if (file.size < SAMPLE) return null;
  const chunks: Uint8Array[] = [];
  for (const part of [0.25, 0.5, 0.75, 1]) {
    chunks.push(await file.read(Math.floor((file.size - SAMPLE) * part), SAMPLE));
  }
  return `${file.size}-${hash(chunks)}`;
}

/** Name for a cover. Songs of one album share a cover, so equal images get equal names. */
export function coverName(image: Uint8Array): string {
  const middle = Math.floor(image.length / 2);
  const samples = [image.subarray(0, SAMPLE), image.subarray(middle, middle + SAMPLE), image.subarray(-SAMPLE)];
  const isPng = image[0] === 0x89 && image[1] === 0x50;
  return `${image.length.toString(36)}-${hash(samples)}.${isPng ? 'png' : 'jpg'}`;
}
