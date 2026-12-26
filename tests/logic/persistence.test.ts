import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  loadPlaylists,
  removeFromPlaylist,
  renamePlaylist,
  savePlaylistOrder,
} from '@/db/playlists';
import { migrate } from '@/db/schema';
import { readSetting, writeSetting } from '@/db/settings';
import { addSource, loadSources } from '@/db/sources';
import {
  deleteTracks,
  editTrack,
  loadTracks,
  recordFoundFiles,
  recordPlay,
  saveTrackOrder,
  setTrackStatus,
} from '@/db/tracks';
import { Importer } from '@/library/importer';

import { DiskPlatform } from '../support/diskPlatform';
import { NodeDatabase, openTestDatabase } from '../support/nodeDatabase';

let folder: string;
let file: string;
let db: NodeDatabase;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-db-'));
  file = path.join(folder, 'library.db');
  db = openTestDatabase(file);
});

afterEach(() => {
  db.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

/** Closes the app properly and starts it again. */
function restart() {
  db.close();
  db = openTestDatabase(file);
}

/** What the next start finds when the process is killed now: only what has reached the files. */
function killAndRestart() {
  const crashed = path.join(folder, 'after-crash.db');
  for (const suffix of ['', '-wal']) {
    if (fs.existsSync(file + suffix)) fs.copyFileSync(file + suffix, crashed + suffix);
  }
  db.close();
  db = openTestDatabase(crashed);
}

const everything = () => ({
  tracks: loadTracks(db),
  playlists: loadPlaylists(db),
  sources: loadSources(db),
});

/** Adds songs without files behind them and returns their ids. */
function addSongs(count: number): number[] {
  const { id } = addSource(db, { kind: 'folder', uri: 'content://music', name: 'Music' });
  const files = Array.from({ length: count }, (_, i) => ({
    key: `/music/${i}.mp3`,
    uri: `content://music/${i}`,
    name: `Song ${i}.mp3`,
    folder: 'Music',
  }));
  return recordFoundFiles(db, id, 1, files).added;
}

const playlist = (id: number) => loadPlaylists(db).find((candidate) => candidate.id === id);

test.each([
  ['closed', restart],
  ['killed', killAndRestart],
])('an imported library is complete after the app was %s', async (_, startAgain) => {
  const device = new DiskPlatform();
  try {
    device.put('id3v23-cover.mp3', 'Music/a.mp3');
    device.put('id3v24-unicode.mp3', 'Music/b.mp3');
    device.put('untagged.mp3', 'Music/c.mp3');
    device.put('untagged.mp3', 'Music/copy of c.mp3');
    const source = addSource(db, { kind: 'folder', uri: device.folder('Music'), name: 'Music' });
    await new Importer(db, device).scan([source], new AbortController().signal);

    const [a, b, c] = loadTracks(db).map((track) => track.id);
    editTrack(db, a!, { title: 'My title', artist: '' });
    setTrackStatus(db, [b!], 'hidden');
    recordPlay(db, c!);
    saveTrackOrder(db, [c!, a!, b!]);
    addToPlaylist(db, 1, [c!, a!]);
    addToPlaylist(db, createPlaylist(db, 'Road trip'), [a!, b!, c!]);
    writeSetting(db, 'sort', 'artist');

    const before = everything();
    expect(before.tracks).toHaveLength(4);
    startAgain();
    expect(everything()).toEqual(before);
    expect(readSetting(db, 'sort')).toBe('artist');
  } finally {
    device.cleanUp();
  }
});

describe('playlists survive a restart after', () => {
  let songs: number[];
  let mix: number;

  beforeEach(() => {
    songs = addSongs(6);
    mix = createPlaylist(db, 'Mix');
    addToPlaylist(db, mix, songs.slice(0, 4));
  });

  test('creating, with songs in the order they were added', () => {
    const [a, b, c, d] = songs as [number, number, number, number];
    const other = createPlaylist(db, 'Other');
    addToPlaylist(db, other, [c, a, d]);
    addToPlaylist(db, other, [b]);
    restart();
    expect(playlist(mix)).toMatchObject({ kind: 'user', name: 'Mix', trackIds: [a, b, c, d] });
    expect(playlist(other)!.trackIds).toEqual([c, a, d, b]);
  });

  test('renaming', () => {
    renamePlaylist(db, mix, 'Späti 🌙');
    restart();
    expect(playlist(mix)!.name).toBe('Späti 🌙');
  });

  test('deleting, which leaves the songs in the library', () => {
    deletePlaylist(db, mix);
    restart();
    expect(playlist(mix)).toBeUndefined();
    expect(loadTracks(db)).toHaveLength(6);
  });

  test('reordering, also when songs are added later', () => {
    const [a, b, c, d, e] = songs as [number, number, number, number, number];
    savePlaylistOrder(db, mix, [d, a, c, b]);
    addToPlaylist(db, mix, [e]);
    restart();
    expect(playlist(mix)!.trackIds).toEqual([d, a, c, b, e]);
  });

  test('adding several songs at once, of which some are already there', () => {
    expect(addToPlaylist(db, mix, songs)).toBe(2);
    restart();
    expect(playlist(mix)!.trackIds).toEqual(songs);
  });

  test('removing several songs at once', () => {
    removeFromPlaylist(db, mix, [songs[0]!, songs[2]!]);
    restart();
    expect(playlist(mix)!.trackIds).toEqual([songs[1], songs[3]]);
  });

  test('deleting a song from the library, which takes it out of every playlist', () => {
    addToPlaylist(db, 1, [songs[1]!]);
    deleteTracks(db, [songs[1]!]);
    restart();
    expect(playlist(mix)!.trackIds).toEqual([songs[0], songs[2], songs[3]]);
    expect(playlist(1)!.trackIds).toEqual([]);
  });

  test('removing a song from the library and restoring it, which puts it back into place', () => {
    setTrackStatus(db, [songs[1]!], 'removed');
    restart();
    expect(playlist(mix)!.trackIds).toEqual([songs[0], songs[2], songs[3]]);
    setTrackStatus(db, [songs[1]!], 'active');
    restart();
    expect(playlist(mix)!.trackIds).toEqual(songs.slice(0, 4));
  });
});

describe('"Liked Songs"', () => {
  test('is there from the start and comes first', () => {
    createPlaylist(db, 'Newer');
    expect(loadPlaylists(db)[0]).toMatchObject({ id: 1, kind: 'liked', name: 'Liked Songs' });
  });

  test('cannot be renamed, deleted or created a second time', () => {
    renamePlaylist(db, 1, 'Other');
    deletePlaylist(db, 1);
    expect(() => db.exec(`INSERT INTO playlists (kind, name, created_at) VALUES ('liked', 'x', 0)`)).toThrow();
    expect(loadPlaylists(db)).toMatchObject([{ kind: 'liked', name: 'Liked Songs' }]);
  });
});

test('a change that fails halfway leaves nothing behind', () => {
  const [song] = addSongs(1);
  const before = everything();
  expect(() =>
    db.transaction(() => {
      addToPlaylist(db, createPlaylist(db, 'Half done'), [song!]);
      throw new Error('out of storage');
    })
  ).toThrow('out of storage');
  expect(everything()).toEqual(before);
  // The connection still works afterwards.
  expect(createPlaylist(db, 'Next')).toBeGreaterThan(1);
});

test('a library from a newer version of the app is refused and left alone', () => {
  db.exec('PRAGMA user_version = 999');
  expect(() => migrate(db)).toThrow('newer version');
  expect(loadPlaylists(db)).toHaveLength(1);
});
