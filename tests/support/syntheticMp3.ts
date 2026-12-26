import type { Source } from '@/db/sources';
import type { FoundFile } from '@/db/tracks';
import type { AudioFile } from '@/library/audioFile';
import type { ImportPlatform } from '@/library/importer';

const FRAME = 417; // 128 kbit/s, 44.1 kHz, MPEG-1 Layer III
const FRAMES = 12;

function textFrame(id: string, text: string): Buffer {
  return frame(id, Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]));
}

/** `USLT` in UTF-16, with an empty description. */
function lyricsFrame(text: string): Buffer {
  return frame('USLT', Buffer.concat([Buffer.from('\x01eng', 'latin1'), Buffer.from(`\ufeff\0\ufeff${text}`, 'utf16le')]));
}

function frame(id: string, body: Buffer): Buffer {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'latin1');
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
}

type Tags = {
  title: string;
  artist: string;
  album: string;
  lyrics?: string;
  /** The length that the file claims to have. */
  seconds?: number;
};

/** A tiny but valid MP3 file with ID3v2.3 tags. `seed` makes its sound data unique. */
export function syntheticMp3(tags: Tags, seed: number) {
  const frames = Buffer.concat([
    textFrame('TIT2', tags.title),
    textFrame('TPE1', tags.artist),
    textFrame('TALB', tags.album),
    ...(tags.lyrics === undefined ? [] : [lyricsFrame(tags.lyrics)]),
  ]);
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) header[6 + i] = (frames.length >> (7 * (3 - i))) & 0x7f;

  const sound = Buffer.alloc(FRAME * FRAMES);
  for (let i = 0; i < FRAMES; i++) {
    sound.set([0xff, 0xfb, 0x90, 0x00], i * FRAME);
    // Behind the side information, where any bytes are fine.
    for (let at = 40; at + 4 <= FRAME; at += 40) sound.writeUInt32BE(seed, i * FRAME + at);
  }
  if (tags.seconds !== undefined) {
    // The header of files with a variable bit rate: a mark, what follows, the frames and the bytes.
    sound.write('Xing', 36, 'latin1');
    sound.writeUInt32BE(3, 40);
    sound.writeUInt32BE(Math.round((tags.seconds * 44_100) / 1152), 44);
    sound.writeUInt32BE(sound.length, 48);
  }
  return Buffer.concat([header, frames, sound]);
}

/** A folder with any number of songs that exist only in memory. */
export class SyntheticPlatform implements ImportPlatform {
  /** File number to the number whose content it has. Equal contents make duplicates. */
  readonly files = new Map<number, number>();

  constructor(count: number) {
    for (let i = 0; i < count; i++) this.files.set(i, i);
  }

  async listFiles(_source: Source, report: (files: FoundFile[]) => void) {
    const all = [...this.files.keys()];
    for (let i = 0; i < all.length; i += 500) {
      report(
        all.slice(i, i + 500).map((n) => ({
          key: `/music/${n}.mp3`,
          uri: `memory:${n}`,
          name: `${n}.mp3`,
          folder: `Artist ${n % 200}`,
          modifiedAt: 1,
        }))
      );
      await null;
    }
  }

  openFile(uri: string): AudioFile {
    const content = this.files.get(Number(uri.slice('memory:'.length)));
    if (content === undefined) throw new Error('No such file');
    const bytes = syntheticMp3(
      {
        title: `Song ${content}`,
        artist: `Artist ${content % 200}`,
        album: `Album ${content % 900}`,
      },
      content
    );
    return {
      size: bytes.length,
      read: async (position, length) => new Uint8Array(bytes.subarray(position, position + length)),
      close: () => {},
    };
  }

  async takeFile(): Promise<never> {
    throw new Error('Not needed here');
  }
  discardFile() {}
  async saveCover() {
    return null;
  }
}
