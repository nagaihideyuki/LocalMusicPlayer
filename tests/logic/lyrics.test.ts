import fs from 'node:fs';
import path from 'node:path';

import * as fc from 'fast-check';

import type { SongFile } from '@/db/tracks';
import { readLyrics } from '@/library/audioFile';
import { findLine, parseLyrics, type Lyrics } from '@/library/lyrics';
import { LyricsFinder } from '@/library/LyricsFinder';
import { decodeText } from '@/utils/text';

import { FIXTURES, openDiskFile } from '../support/diskPlatform';

/** The songs in this folder were tagged by mutagen. See `scripts/make-lyrics-fixtures.py`. */
const SONGS = path.join(__dirname, '..', 'fixtures-lyrics');

const synced = (...lines: [time: number, text: string][]): Lyrics => ({
  kind: 'synced',
  lines: lines.map(([time, text]) => ({ time, text })),
});
const plain = (...lines: string[]): Lyrics => ({ kind: 'plain', lines });

describe('LRC text', () => {
  test('times with two, three, one or no decimals', () => {
    expect(parseLyrics('[00:01.25]a\n[00:02.125]b\n[00:03.5]c\n[1:04]d\n[00:65:50]e\n[100:00,5]f')).toEqual(
      synced([1.25, 'a'], [2.125, 'b'], [3.5, 'c'], [64, 'd'], [65.5, 'e'], [6000.5, 'f'])
    );
  });

  test('a line with several times appears at each of them', () => {
    expect(parseLyrics('[00:10.00][00:30.00] [00:50.00]Chorus\n[00:20.00]Verse')).toEqual(
      synced([10, 'Chorus'], [20, 'Verse'], [30, 'Chorus'], [50, 'Chorus'])
    );
  });

  test('information about the song is not part of the lyrics', () => {
    const info = '[ar:The Testers]\n[ti:Blue [Live] Hour]\n[AL: First]\n[by:x]\n[length: 03:12]\n[re:tool]\n[#:note]\n';
    expect(parseLyrics(`${info}[00:01.00]a\n[00:02.00]b`)).toEqual(synced([1, 'a'], [2, 'b']));
    expect(parseLyrics(info)).toBeNull();
  });

  test('a positive offset makes the lyrics come sooner, a negative one later', () => {
    const text = '[00:01.00]a\n[00:02.00]b\n[00:03.00]c';
    expect(parseLyrics(`[offset:+500]\n${text}`)).toEqual(synced([0.5, 'a'], [1.5, 'b'], [2.5, 'c']));
    expect(parseLyrics(`${text}\n[Offset: -1000]`)).toEqual(synced([2, 'a'], [3, 'b'], [4, 'c']));
    // Nothing comes before the song.
    expect(parseLyrics(`[offset:1500]\n${text}`)).toEqual(synced([0, 'a'], [0.5, 'b'], [1.5, 'c']));
  });

  test('times of single words are left out', () => {
    expect(
      parseLyrics('[00:01.00]<00:01.00>When <00:01.50> the<00:02.00> sun\n[00:03.00]Goes [00:03.50]down')
    ).toEqual(synced([1, 'When the sun'], [3, 'Goes down']));
  });

  test('a translation at the same time joins its line, in any order of the file', () => {
    expect(parseLyrics('[00:01.00]夜\n[00:03.00]星\n[00:01.00]Night\n[00:03.01]Star')).toEqual(
      synced([1, '夜\nNight'], [3, '星\nStar'])
    );
  });

  test('a row without a time goes on with the line above it', () => {
    expect(parseLyrics('Blue Hour\n\n[00:01.00]a\nmore of a\n\n[00:02.00]b\n[Chorus]')).toEqual(
      synced([1, 'a\nmore of a'], [2, 'b\n[Chorus]'])
    );
  });

  test('empty lines become a note when the singer rests, and are left out otherwise', () => {
    expect(
      parseLyrics('[00:00.00]\n[00:12.00]a\n[00:15.00]\n[00:16.00]b\n[00:20.00] \n[00:22.00]\n[00:40.00]c\n[00:44.00]')
    ).toEqual(synced([0, '♪'], [12, 'a'], [16, 'b'], [20, '♪'], [40, 'c'], [44, '♪']));
  });

  test.each([
    ['Windows', '\r\n'],
    ['old Mac programs and iTunes', '\r'],
  ])('line breaks of %s', (_, lineBreak) => {
    expect(parseLyrics(['[00:01.00]a', '[00:02.00]b'].join(lineBreak))).toEqual(synced([1, 'a'], [2, 'b']));
    expect(parseLyrics(['a', '', 'b'].join(lineBreak))).toEqual(plain('a', '', 'b'));
  });

  test('text without times is plain', () => {
    expect(parseLyrics('\n\n[Verse 1: Björk]\nWords (at 12:30)\n\n\n\n[Chorus]\nMore words\n\n')).toEqual(
      plain('[Verse 1: Björk]', 'Words (at 12:30)', '', '[Chorus]', 'More words')
    );
  });

  test('a single time cannot be followed, so the text is plain', () => {
    expect(parseLyrics('[00:00.00]First\nSecond\nThird\n[03:00.00]')).toEqual(plain('First', 'Second', 'Third'));
    expect(parseLyrics('[00:00.00]First\n[00:00.00]Second')).toEqual(plain('First', 'Second'));
  });

  test.each(['', ' \n\r\n ', '\ufeff', '\0', '[00:01.00]', '[00:01.00]\n[00:09.00]\n[00:30.00]'])(
    'nothing to read in %j',
    (text) => expect(parseLyrics(text)).toBeNull()
  );

  test('any text gives usable lyrics', async () => {
    const piece = fc.constantFrom('[00:01.00]', '[00:59.9]', '[12:34]', '<00:02.00>', '[offset:900]', '[ar:x]', '[', ']', '\n', '\r', ' ', 'word', '夜', '\0');
    await fc.assert(
      fc.property(fc.oneof(fc.array(piece).map((pieces) => pieces.join('')), fc.string()), (text) => {
        const lyrics = parseLyrics(text);
        if (lyrics === null) return;
        if (lyrics.kind === 'plain') return expect(lyrics.lines.join('').trim()).not.toBe('');
        const times = lyrics.lines.map((line) => line.time);
        expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
        expect(times.length).toBeGreaterThan(1);
        expect(times.every((time) => time >= 0 && Number.isFinite(time))).toBe(true);
        expect(lyrics.lines.every((line) => line.text !== '')).toBe(true);
      }),
      { numRuns: 2000 }
    );
  });

  test('very long lyrics are read without delay', () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => `[${Math.floor(i / 60)}:${i % 60}.00]Line ${i}`);
    const start = performance.now();
    expect(parseLyrics(rows.join('\n'))?.lines).toHaveLength(50_000);
    expect(parseLyrics('['.repeat(200_000))).not.toBeNull();
    expect(parseLyrics('[00:01.00]'.repeat(20_000))).toBeNull();
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('the line at a position', () => {
  const lines = [2, 5, 9].map((time) => ({ time, text: '' }));

  test.each([[0, -1], [1.99, -1], [2, 0], [4.99, 0], [5, 1], [8, 1], [9, 2], [1000, 2]])(
    'at %d s it is line %d',
    (position, line) => expect(findLine(lines, position)).toBe(line)
  );

  test('is the same as looking at every line', async () => {
    await fc.assert(
      fc.property(fc.uniqueArray(fc.nat(500)), fc.nat(500), (times, position) => {
        const sorted = times.sort((a, b) => a - b).map((time) => ({ time, text: '' }));
        expect(findLine(sorted, position)).toBe(sorted.filter((line) => line.time <= position).length - 1);
      })
    );
  });
});

describe('embedded lyrics', () => {
  const read = async (song: string, folder = SONGS) => {
    const file = openDiskFile(path.join(folder, song));
    try {
      return await readLyrics(file, song);
    } finally {
      file.close();
    }
  };
  const ASIAN = synced([1, '夜の街を歩く'], [3.5, '你好，世界'], [6, '안녕하세요']);

  test('USLT with LRC text: times, offset and a repeated line', async () => {
    expect(await read('uslt-lrc.mp3')).toEqual(
      synced([0.5, 'First line'], [2, 'Chorus'], [4.623, 'Last verse'], [6.75, 'Chorus'])
    );
  });

  test.each([
    ['USLT in UTF-16', 'uslt-lrc-utf16.mp3'],
    ['USLT in UTF-16 without a byte order mark', 'uslt-lrc-utf16be.mp3'],
    ['USLT in UTF-8 that claims to be Latin-1', 'uslt-lrc-mislabelled.mp3'],
    ['TXXX called SYNCEDLYRICS', 'txxx.mp3'],
    ['an APEv2 tag at the end of an MP3', 'apev2.mp3'],
    ['M4A', 'itunes.m4a'],
    ['FLAC', 'vorbis-comment.flac'],
    ['Ogg', 'vorbis.ogg'],
  ])('Japanese, Chinese and Korean in %s', async (_, song) => {
    expect(await read(song)).toEqual(ASIAN);
  });

  test('USLT in the Latin alphabet of Windows', async () => {
    expect(await read('uslt-lrc-windows.mp3')).toEqual(synced([1, 'Déjà vu'], [2, 'Don’t']));
  });

  test('USLT without times', async () => {
    expect(await read('uslt-plain.mp3')).toEqual(
      plain('No times in here', 'only words', '', '[Chorus]', 'Sing it again')
    );
  });

  test('SYLT with a time for each line', async () => {
    expect(await read('sylt.mp3')).toEqual(
      synced([1, 'First line'], [2.5, 'Second line'], [4.75, 'Third line'])
    );
    expect(await read('sylt-utf16.mp3')).toEqual(synced([1, '夜の街'], [2.5, '你好'], [4.75, '안녕']));
  });

  test('SYLT with a time for each syllable', async () => {
    expect(await read('sylt-syllables.mp3')).toEqual(
      synced([1, 'Strangers in the night'], [4, 'Exchanging glances'])
    );
  });

  test('SYLT with times in MPEG frames', async () => {
    // A frame of these files has 576 samples, 22 050 of which make a second.
    const lyrics = await read('sylt-mpeg-frames.mp3');
    expect(lyrics?.lines).toEqual([
      { time: expect.closeTo((100 * 576) / 22050, 2), text: 'Frame 100' },
      { time: expect.closeTo((1000 * 576) / 22050, 2), text: 'Frame 1000' },
    ]);
  });

  test('lyrics with times win over plain ones, and chords are no lyrics', async () => {
    expect(await read('sylt-chords-and-uslt.mp3')).toEqual(synced([1, 'With times'], [2, 'and in order']));
    expect(await read('chords-only.mp3')).toBeNull();
  });

  test('songs without lyrics', async () => {
    expect(await read('none.mp3')).toBeNull();
    for (const song of fs.readdirSync(FIXTURES)) expect(await read(song, FIXTURES)).toBeNull();
  });
});

describe('files next to a song', () => {
  const lrc = '[00:01.00]夜\n[00:02.00]Déjà';
  const utf16 = (littleEndian: boolean) => {
    const bytes = Buffer.from(`\ufeff${lrc}`, 'utf16le');
    return new Uint8Array(littleEndian ? bytes : bytes.swap16());
  };

  test.each([
    ['UTF-8', new Uint8Array(Buffer.from(lrc))],
    ['UTF-8 with a byte order mark', new Uint8Array(Buffer.from(`\ufeff${lrc}`))],
    ['UTF-16, little endian', utf16(true)],
    ['UTF-16, big endian', utf16(false)],
  ])('%s', (_, bytes) => {
    expect(parseLyrics(decodeText(bytes))).toEqual(synced([1, '夜'], [2, 'Déjà']));
  });

  test('Windows Latin', () => {
    expect(decodeText(new Uint8Array([0x44, 0xe9, 0x6a, 0xe0, 0x20, 0x93, 0x76, 0x75, 0x94]))).toBe('Déjà “vu”');
  });
});

describe('finding lyrics', () => {
  let reads: string[];
  let sidecar: string | null;
  let isBroken: boolean;
  let finder: LyricsFinder;

  beforeEach(() => {
    reads = [];
    sidecar = null;
    isBroken = false;
    finder = new LyricsFinder({
      openFile: (uri) => {
        reads.push(uri);
        if (isBroken) throw new Error('Permission denied');
        return openDiskFile(path.join(SONGS, uri));
      },
      readLyricsFile: async () => {
        if (sidecar === null) throw new Error('No such file');
        return new Uint8Array(Buffer.from(sidecar));
      },
    });
  });

  const song = (fileName: string, id = 1): SongFile => ({ id, uri: fileName, fileName, key: fileName });

  test('a music file is read once, whether it has lyrics or not', async () => {
    const [first, again] = await Promise.all([finder.find(song('sylt.mp3')), finder.find(song('sylt.mp3'))]);
    expect(first?.kind).toBe('synced');
    expect(again).toBe(first);
    expect(await finder.find(song('none.mp3', 2))).toBeNull();
    expect(await finder.find(song('none.mp3', 2))).toBeNull();
    expect(reads).toEqual(['sylt.mp3', 'none.mp3']);

    finder.forget();
    await finder.find(song('sylt.mp3'));
    expect(reads).toHaveLength(3);
  });

  test('a file next to the song may appear later', async () => {
    expect(await finder.find(song('none.mp3'))).toBeNull();
    sidecar = '[00:01.00]From\n[00:02.00]the file';
    expect(await finder.find(song('none.mp3'))).toEqual(synced([1, 'From'], [2, 'the file']));
  });

  test('lines with times win, and otherwise the tags do', async () => {
    const plain = await finder.find(song('uslt-plain.mp3'));
    const timed = await finder.find(song('sylt.mp3', 2));
    expect([plain?.kind, timed?.kind]).toEqual(['plain', 'synced']);

    sidecar = '[00:01.00]From\n[00:02.00]the file';
    expect(await finder.find(song('uslt-plain.mp3'))).toEqual(synced([1, 'From'], [2, 'the file']));
    expect(await finder.find(song('sylt.mp3', 2))).toBe(timed);

    sidecar = 'From\nthe file';
    expect(await finder.find(song('none.mp3', 3))).toMatchObject({ kind: 'plain', lines: ['From', 'the file'] });
    expect(await finder.find(song('uslt-plain.mp3'))).toBe(plain);
  });

  test('a song that cannot be read has no lyrics for now', async () => {
    isBroken = true;
    expect(await finder.find(song('sylt.mp3'))).toBeNull();
    isBroken = false;
    expect(await finder.find(song('sylt.mp3'))).not.toBeNull();
  });

  test('only so many are kept in memory', async () => {
    for (let id = 1; id <= 101; id++) await finder.find(song('sylt.mp3', id));
    reads = [];
    await finder.find(song('sylt.mp3', 101));
    expect(reads).toHaveLength(0);
    await finder.find(song('sylt.mp3', 1));
    expect(reads).toHaveLength(1);
  });
});
