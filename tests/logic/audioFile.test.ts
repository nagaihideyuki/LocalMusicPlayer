import path from 'node:path';

import { coverName, fingerprint, readTags, type AudioFile } from '@/library/audioFile';

import { FIXTURES, openDiskFile } from '../support/diskPlatform';

async function read(fixture: string) {
  const file = openDiskFile(path.join(FIXTURES, fixture));
  try {
    return await readTags(file, fixture);
  } finally {
    file.close();
  }
}

const inMemory = (bytes: Uint8Array): AudioFile => ({
  size: bytes.length,
  read: async (position, length) => bytes.slice(position, position + length),
  close: () => {},
});

const isJpeg = (bytes: Uint8Array | null) => bytes?.[0] === 0xff && bytes[1] === 0xd8;

describe('embedded tags', () => {
  test('MP3 with ID3v2.3 and a cover; "AC/DC" stays one artist', async () => {
    const tags = await read('id3v23-cover.mp3');
    expect(tags).toMatchObject({ title: 'Blue Hour', artist: 'AC/DC', album: 'First Pressing' });
    expect(isJpeg(tags.cover)).toBe(true);
  });

  test('MP3 with ID3v2.4 and text beyond Latin letters', async () => {
    expect(await read('id3v24-unicode.mp3')).toMatchObject({
      title: '夜の散歩',
      artist: 'Björk Guðmundsdóttir',
      album: '第一集',
      cover: null,
    });
  });

  test.each(['id3v1.mp3', 'vorbis-comment-cover.flac', 'itunes-cover.m4a', 'vorbis.ogg', 'opus.opus', 'riff-info.wav'])(
    '%s',
    async (fixture) => {
      const tags = await read(fixture);
      expect(tags).toMatchObject({ title: 'Blue Hour', artist: 'The Testers', album: 'First Pressing' });
      expect(isJpeg(tags.cover)).toBe(fixture.includes('cover'));
    }
  );

  test('a file without tags gives nothing but its duration', async () => {
    const { duration, ...tags } = await read('untagged.mp3');
    expect(tags).toEqual({ title: null, artist: null, album: null, cover: null });
    expect(duration).toBeCloseTo(3, 0);
  });

  test.each([
    'id3v23-cover.mp3',
    'id3v24-unicode.mp3',
    'id3v1.mp3',
    'vorbis-comment-cover.flac',
    'itunes-cover.m4a',
    'vorbis.ogg',
    'opus.opus',
    'riff-info.wav',
  ])('%s has the right duration', async (fixture) => {
    expect((await read(fixture)).duration).toBeCloseTo(3, 0);
  });

  test.each([
    ['long.ogg', 90],
    ['vbr-without-length.mp3', 30],
  ])('%s does not tell its length in the first bytes', async (fixture, seconds) => {
    expect((await read(fixture)).duration).toBeCloseTo(seconds, 0);
  });

  test('damaged files are reported', async () => {
    const noise = new Uint8Array(20_000).map((_, i) => (i * 7919) % 251);
    await expect(readTags(inMemory(noise), 'noise.flac')).rejects.toThrow();
  });
});

describe('fingerprint', () => {
  const bytes = (size: number) => new Uint8Array(size).map((_, i) => (i * i) % 256);

  test('is equal for equal content and differs for any other', async () => {
    const original = await fingerprint(inMemory(bytes(50_000)));
    expect(await fingerprint(inMemory(bytes(50_000)))).toBe(original);
    expect(await fingerprint(inMemory(bytes(50_001)))).not.toBe(original);

    const middle = bytes(50_000);
    middle[25_000]! ^= 1;
    expect(await fingerprint(inMemory(middle))).not.toBe(original);
  });

  test('does not compare files too small to hold music', async () => {
    expect(await fingerprint(inMemory(bytes(100)))).toBeNull();
  });
});

test('equal covers share a name, and the name tells the format', () => {
  const jpeg = new Uint8Array(5000).fill(7);
  expect(coverName(jpeg)).toBe(coverName(jpeg.slice()));
  expect(coverName(jpeg)).toMatch(/\.jpg$/);
  const png = jpeg.slice();
  png.set([0x89, 0x50, 0x4e, 0x47]);
  expect(coverName(png)).toMatch(/\.png$/);
});
