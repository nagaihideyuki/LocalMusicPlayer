import { isAudioFile, mayBeFolder } from '@/library/audioFormats';
import { locateDocument, locateFile } from '@/library/fileKey';
import { guessFromFileName } from '@/library/fileName';

describe('title and artist from a file name', () => {
  test.each<[string, string, string | null]>([
    ['Blue Hour.mp3', 'Blue Hour', null],
    ['The Testers - Blue Hour.flac', 'Blue Hour', 'The Testers'],
    ['01 - The Testers - Blue Hour.mp3', 'Blue Hour', 'The Testers'],
    ['01 Blue Hour.mp3', 'Blue Hour', null],
    ['01. Blue Hour.mp3', 'Blue Hour', null],
    ['7. Blue Hour.mp3', 'Blue Hour', null],
    ['12) Blue Hour.mp3', 'Blue Hour', null],
    ['1-07 Blue Hour.m4a', 'Blue Hour', null],
    ['03_The_Testers_-_Blue_Hour.ogg', 'Blue Hour', 'The Testers'],
    ['The Testers – Blue Hour.mp3', 'Blue Hour', 'The Testers'],
    ['The Testers - First Pressing - 05 - Blue Hour.mp3', 'Blue Hour', 'The Testers'],
    ['The Testers - Blue Hour - Live.mp3', 'Blue Hour - Live', 'The Testers'],
    ['AC-DC - Thunderstruck.mp3', 'Thunderstruck', 'AC-DC'],
    ['夜の散歩.mp3', '夜の散歩', null],
  ])('%s', (fileName, title, artist) => {
    expect(guessFromFileName(fileName)).toEqual({ title, artist });
  });

  test.each([
    '99 Problems',
    '7 rings',
    '1979',
    '1-800-273-8255',
    '4.44',
    '1.5 Miles',
    '24K Magic',
    '007 Theme',
    '01',
    'Track 01',
    'Vol. 2',
  ])('"%s" keeps its number', (title) => {
    expect(guessFromFileName(`${title}.mp3`).title).toBe(title);
  });

  test('never gives an empty title', () => {
    for (const name of ['.mp3', '01 - .mp3', '_.mp3', ' - .mp3', '-.mp3']) {
      expect(guessFromFileName(name).title.length).toBeGreaterThan(0);
    }
  });
});

describe('file types', () => {
  test('recognises the supported formats in any case', () => {
    for (const name of ['a.mp3', 'a.FLAC', 'a.m4a', 'a.Wav', 'a.ogg', 'a.opus']) {
      expect(isAudioFile(name)).toBe(true);
    }
    for (const name of ['a.jpg', 'a.wma', 'mp3', '._a.mp3', 'a.mp3.part']) {
      expect(isAudioFile(name)).toBe(false);
    }
  });

  test('looks into folders whose name contains a dot', () => {
    expect(mayBeFolder('Vol. 2')).toBe(true);
    expect(mayBeFolder('R.E.M.')).toBe(true);
    expect(mayBeFolder('cover.jpg')).toBe(false);
    expect(mayBeFolder('.thumbnails')).toBe(false);
  });
});

describe('one file, one key', () => {
  const TREE = 'content://com.android.externalstorage.documents/tree/primary%3AMusic';

  test('a picked folder and the media library agree on a file', () => {
    const picked = locateDocument(`${TREE}/document/primary%3AMusic%2FBest%20of%2F%231%20Crush.mp3`);
    const scanned = locateFile('/storage/emulated/0/Music/Best of/#1 Crush.mp3');
    expect(picked).toEqual(scanned);
    expect(picked).toEqual({
      key: '/storage/emulated/0/Music/Best of/#1 Crush.mp3',
      name: '#1 Crush.mp3',
      folder: 'Music/Best of',
    });
  });

  test('works for SD cards, the Documents shortcut and the Downloads app', () => {
    const external = 'content://com.android.externalstorage.documents';
    expect(locateDocument(`${external}/tree/1A2B-3C4D%3AMusic/document/1A2B-3C4D%3AMusic%2Fa.mp3`)).toEqual({
      key: '/storage/1A2B-3C4D/Music/a.mp3',
      name: 'a.mp3',
      folder: 'SD card/Music',
    });
    expect(locateDocument(`${external}/document/home%3Aa.mp3`).key).toBe('/storage/emulated/0/Documents/a.mp3');
    expect(
      locateDocument(
        'content://com.android.providers.downloads.documents/document/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2Fa.mp3'
      ).key
    ).toBe('/storage/emulated/0/Download/a.mp3');
  });

  test('gives the name of a picked folder', () => {
    // This is what Android 14 returned for Music/Test.
    expect(locateDocument(`${TREE}%2FTest/`)).toMatchObject({ name: 'Test', folder: 'Music' });
    expect(locateDocument(TREE).name).toBe('Music');
    expect(locateDocument('content://com.android.externalstorage.documents/tree/1A2B-3C4D%3A/').name).toBe('1A2B-3C4D');
  });

  test('a second Android user sees the same key', () => {
    expect(locateFile('/storage/emulated/10/Music/a.mp3').key).toBe('/storage/emulated/0/Music/a.mp3');
  });

  test('falls back to the opaque id of an unknown storage app', () => {
    const one = locateDocument('content://org.example.files/tree/root/document/root%2Fa.mp3');
    const two = locateDocument('content://org.example.files/tree/root/document/root%2Fb.mp3');
    expect(one.key).not.toBe(two.key);
    expect(one.name).toBe('a.mp3');
  });
});
