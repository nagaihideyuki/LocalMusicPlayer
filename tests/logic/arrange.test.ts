import type { Track } from '@/db/tracks';
import {
  filterTracks,
  groupTracks,
  isInLibrary,
  recentlyPlayed,
  sortTracks,
  type SortKey,
} from '@/library/arrange';
import { fold, searchTerms, sortKey } from '@/utils/text';

let nextId = 1;
beforeEach(() => (nextId = 1));

function song(title: string, artist: string | null = null, more: Partial<Track> = {}): Track {
  const id = nextId++;
  const album = more.album ?? null;
  return {
    ...{ id, title, artist, album, duration: 200, artwork: null, uri: 'x', fileName: '', folder: '' },
    ...{ size: null, addedAt: id, position: id, status: 'active', duplicateOf: null, tags: 'read' },
    ...{ edited: false, playCount: 0, lastPlayedAt: null },
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
    searchText: fold([title, artist, album].filter(Boolean).join(' ')),
    ...more,
  };
}

const order = (tracks: Track[], by: SortKey, descending = false) =>
  sortTracks(tracks, { by, descending }).map((track) => track.title);

describe('sorting', () => {
  test('by title: ignores case, accents and articles, and counts numbers', () => {
    const songs = ['Zebra', 'éclair', 'The Apple', 'Track 10', 'Track 9', '"Banana"'].map((t) => song(t));
    const sorted = ['The Apple', '"Banana"', 'éclair', 'Track 9', 'Track 10', 'Zebra'];
    expect(order(songs, 'title')).toEqual(sorted);
    expect(order(songs, 'title', true)).toEqual([...sorted].reverse());
  });

  test('by artist: an album stays together, songs without an artist come last both ways', () => {
    const songs = [
      song('b', 'Zoe', { album: 'One' }),
      song('unknown'),
      song('c', 'Abe', { album: 'Two' }),
      song('a', 'Abe', { album: 'Two' }),
      song('d', 'Abe', { album: 'One' }),
    ];
    expect(order(songs, 'artist')).toEqual(['d', 'a', 'c', 'b', 'unknown']);
    expect(order(songs, 'artist', true)).toEqual(['b', 'd', 'a', 'c', 'unknown']);
  });

  test('by duration, date added and own order', () => {
    const songs = [
      song('long', null, { duration: 300, addedAt: 2, position: 2 }),
      song('unknown', null, { duration: null, addedAt: 3, position: 0 }),
      song('short', null, { duration: 100, addedAt: 1, position: 1 }),
    ];
    expect(order(songs, 'duration')).toEqual(['short', 'long', 'unknown']);
    expect(order(songs, 'duration', true)).toEqual(['long', 'short', 'unknown']);
    expect(order(songs, 'added', true)).toEqual(['unknown', 'long', 'short']);
    expect(order(songs, 'custom')).toEqual(['unknown', 'short', 'long']);
  });

  test('songs that were added together are listed by title', () => {
    const songs = ['c', 'a', 'b'].map((title) => song(title, null, { addedAt: 5 }));
    expect(order(songs, 'added', true)).toEqual(['a', 'b', 'c']);
  });
});

describe('filtering', () => {
  const none = new Set<number>();
  const songs = () => [
    song('Halo', 'Beyoncé', { album: 'I Am', folder: 'Pop' }),
    song('Hello', 'Adele', { album: '25', folder: 'Pop' }),
    song('Hallelujah', 'Jeff Buckley', { album: 'Grace', folder: 'Rock/90s' }),
  ];
  const search = (query: string) =>
    filterTracks(songs(), null, searchTerms(query), none).map((track) => track.title);

  test('every word has to occur, in any order and any field', () => {
    expect(search('ha')).toEqual(['Halo', 'Hallelujah']);
    expect(search('  BEYONCE ha ')).toEqual(['Halo']);
    expect(search('grace buckley')).toEqual(['Hallelujah']);
    expect(search('halo adele')).toEqual([]);
    expect(search('')).toHaveLength(3);
  });

  test('by liked, artist, album and folder', () => {
    const list = songs();
    const titles = (...args: Parameters<typeof filterTracks>) => filterTracks(...args).map((t) => t.title);
    expect(titles(list, { kind: 'liked' }, [], new Set([list[1]!.id]))).toEqual(['Hello']);
    expect(titles(list, { kind: 'artist', value: 'Adele' }, [], none)).toEqual(['Hello']);
    expect(titles(list, { kind: 'album', value: 'Grace' }, ['x'], none)).toEqual([]);
    expect(titles(list, { kind: 'folder', value: 'Pop' }, ['halo'], none)).toEqual(['Halo']);
  });

  test('the choices for a filter, with counts', () => {
    expect(groupTracks([...songs(), song('x', 'adele'), song('y')], 'artist')).toEqual([
      { value: 'Adele', count: 1 },
      { value: 'adele', count: 1 },
      { value: 'Beyoncé', count: 1 },
      { value: 'Jeff Buckley', count: 1 },
    ]);
  });
});

test('hidden, removed, missing and duplicate songs are not in "All songs"', () => {
  expect(isInLibrary(song('a'))).toBe(true);
  for (const change of [{ status: 'hidden' }, { status: 'removed' }, { uri: null }, { duplicateOf: 1 }] as const) {
    expect(isInLibrary(song('a', null, change))).toBe(false);
  }
});

test('recently played: latest first, without removed songs', () => {
  const songs = [
    song('old', null, { lastPlayedAt: 1 }),
    song('never'),
    song('new', null, { lastPlayedAt: 9 }),
    song('removed', null, { lastPlayedAt: 5, status: 'removed' }),
  ];
  expect(recentlyPlayed(songs).map((track) => track.title)).toEqual(['new', 'old']);
});
