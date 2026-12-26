import fs from 'node:fs';
import path from 'node:path';

import * as fc from 'fast-check';

import { ExpoAudioEngine } from '@/audio/ExpoAudioEngine';
import { PlayerController } from '@/audio/PlayerController';
import { currentEntry } from '@/audio/queue';
import { addSource, loadSources } from '@/db/sources';
import type { Track } from '@/db/tracks';
import { isInLibrary } from '@/library/arrange';
import { LibraryController } from '@/library/LibraryController';
import { EMPTY_LIBRARY, useLibrary } from '@/stores/libraryStore';
import { STOPPED, usePlayer } from '@/stores/playerStore';

import { DiskPlatform } from '../support/diskPlatform';
import { FakeAudioDevice } from '../support/fakeAudio';
import { openTestDatabase, type NodeDatabase } from '../support/nodeDatabase';
import { SEED } from '../support/random';
import { syntheticMp3 } from '../support/syntheticMp3';

let device: FakeAudioDevice;
const mockCreatePlaylist = (options: never) => device.createPlaylist(options);
jest.mock('expo-audio', () => ({
  createAudioPlaylist: (options: never) => mockCreatePlaylist(options),
  setAudioModeAsync: async () => {},
}));

let db: NodeDatabase;
let platform: DiskPlatform;
let library: LibraryController;
let player: PlayerController;

/** Starts the app as `services.ts` does, on top of whatever the database and disk hold. */
function startApp() {
  device = new FakeAudioDevice();
  useLibrary.setState(EMPTY_LIBRARY, true);
  usePlayer.setState(STOPPED, true);
  library = new LibraryController(db, platform);
  library.load();
  player = new PlayerController(
    new ExpoAudioEngine(),
    {
      getTrack: (id) => library.getTrack(id),
      resolveUri: (uri) => uri,
      recordPlay: (id) => library.recordPlay(id),
    },
    db
  );
  library.onTracksChanged = () => player.refresh();
  library.onTrackMerged = (from, to) => player.replaceTrack(from, to);
  player.restore();
}

beforeEach(() => {
  db = openTestDatabase();
  platform = new DiskPlatform();
  startApp();
});
afterEach(() => {
  db.close();
  platform.cleanUp();
});

const state = () => useLibrary.getState();
const listed = () => [...state().tracks.values()].filter(isInLibrary);
const titles = () => listed().map((track) => track.title).sort();
const byTitle = (title: string): Track =>
  [...state().tracks.values()].find((track) => track.title === title)!;
const playlist = (id: number) => state().playlists.find((candidate) => candidate.id === id)!;
const LIKED = 1;

/** Writes a song into a folder of the fake device. Equal numbers make identical files. */
function putSong(file: string, content: number) {
  const target = path.join(platform.root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tags = { title: `Song ${content}`, artist: `Artist ${content}`, album: 'Album' };
  fs.writeFileSync(target, syntheticMp3(tags, content));
  return target;
}
const addFolder = (name: string) =>
  library.addSource({ kind: 'folder', uri: platform.folder(name), name });

/** What the store would hold after a restart. */
function reloaded() {
  const before = state();
  library.load();
  const after = state();
  useLibrary.setState(before, true);
  return after;
}
function expectStoreToMatchDatabase() {
  const { tracks, playlists, liked, sources, sort } = state();
  const fresh = reloaded();
  expect(new Map([...tracks].sort(([a], [b]) => a - b))).toEqual(fresh.tracks);
  expect({ playlists, liked, sources, sort }).toEqual({
    playlists: fresh.playlists,
    liked: fresh.liked,
    sources: fresh.sources,
    sort: fresh.sort,
  });
}

describe('importing', () => {
  test('songs are listed while their tags are still being read', async () => {
    for (let i = 0; i < 5; i++) putSong(`Music/0${i}.mp3`, i);
    const seen: string[] = [];
    const unsubscribe = useLibrary.subscribe(({ progress }) => {
      if (progress && seen.at(-1) !== progress.phase) seen.push(progress.phase);
    });
    const summary = await addFolder('Music');
    unsubscribe();
    expect(summary).toMatchObject({ added: 5, failures: [] });
    expect(seen).toEqual(['listing', 'reading']);
    expect(state()).toMatchObject({ progress: null, lastImport: summary });
    expect(titles()).toEqual(['Song 0', 'Song 1', 'Song 2', 'Song 3', 'Song 4']);
    expectStoreToMatchDatabase();
  });

  test('only one import runs at a time, and it can be cancelled and resumed', async () => {
    for (let i = 0; i < 20; i++) putSong(`Music/${i}.mp3`, i);
    const running = addFolder('Music');
    expect(await library.rescan()).toBeNull();
    library.cancelImport();
    expect((await running)!.cancelled).toBe(true);

    await library.rescan();
    db.exec(`UPDATE tracks SET tags = 'pending' WHERE id > 10`);
    startApp();
    await library.resumeImport();
    expect(state().tracks.size).toBe(20);
    expect([...state().tracks.values()].every((track) => track.tags === 'read')).toBe(true);
    expectStoreToMatchDatabase();
  });

  test('a folder that has become inaccessible is reported and loses nothing', async () => {
    putSong('Music/1.mp3', 1);
    await addFolder('Music');
    fs.renameSync(path.join(platform.root, 'Music'), path.join(platform.root, 'Elsewhere'));
    const summary = await library.rescan();
    expect(summary!.failures).toHaveLength(1);
    expect(titles()).toEqual(['Song 1']);
  });

  test('an unexpected fault ends the import instead of blocking all later ones', async () => {
    putSong('Music/1.mp3', 1);
    const spy = jest.spyOn(db, 'transaction').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await library.addSource({ kind: 'folder', uri: platform.folder('Music'), name: 'Music' });
    spy.mockRestore();
    expect(state().progress).toBeNull();
    expect((await library.rescan())!.added).toBe(1);
  });
});

describe('songs', () => {
  beforeEach(async () => {
    for (let i = 1; i <= 4; i++) putSong(`Music/${i}.mp3`, i);
    await addFolder('Music');
  });

  test('edits show everywhere and can be taken back', () => {
    const { id } = byTitle('Song 2');
    library.editTrack(id, { title: 'Mine', artist: '', artwork: 'covers/x.jpg' });
    expect(library.getTrack(id)).toMatchObject({ title: 'Mine', artist: null, edited: true });
    expect(library.getTrack(id)!.searchText).toBe('mine album');
    expect(library.getFileTags(id)).toMatchObject({ title: 'Song 2', artist: 'Artist 2' });
    library.editTrack(id, { title: null, artist: null, album: null, artwork: null });
    expect(library.getTrack(id)).toMatchObject({ title: 'Song 2', artist: 'Artist 2', edited: false });
    expectStoreToMatchDatabase();
  });

  test('hiding keeps a song in playlists, removing takes it out, both can be undone', async () => {
    const { id } = byTitle('Song 1');
    const list = library.createPlaylist('Mix', [id]);
    library.toggleLike(id);

    library.setStatus([id], 'hidden');
    expect(titles()).not.toContain('Song 1');
    expect(playlist(list).trackIds).toEqual([id]);

    library.setStatus([id], 'removed');
    expect(playlist(list).trackIds).toEqual([]);
    expect(state().liked.has(id)).toBe(false);
    await library.rescan();
    expect(titles()).not.toContain('Song 1');
    // The file was never touched.
    expect(fs.existsSync(path.join(platform.root, 'Music/1.mp3'))).toBe(true);

    library.setStatus([id], 'active');
    expect(titles()).toContain('Song 1');
    expect(playlist(list).trackIds).toEqual([id]);
    expect(state().liked.has(id)).toBe(true);
    expectStoreToMatchDatabase();
  });

  test('deleting files removes the songs, but says so when a file could not be deleted', async () => {
    const [first, second] = [byTitle('Song 1'), byTitle('Song 2')];
    platform.protectedFiles.add(second.uri!);
    const result = await library.deleteFiles([first.id, second.id]);
    expect(result).toEqual({ deleted: 1, stillHaveCopies: 0, failed: 1 });
    expect(fs.existsSync(first.uri!)).toBe(false);
    expect(fs.existsSync(second.uri!)).toBe(true);
    expect(titles()).toEqual(['Song 2', 'Song 3', 'Song 4']);
    expectStoreToMatchDatabase();
  });

  test('after deleting one of two copies the song goes on with the other, likes included', async () => {
    const copy = putSong('Music/copy.mp3', 1);
    expect(await library.rescan()).toMatchObject({ added: 0, duplicates: 1 });
    const { id, uri } = byTitle('Song 1');
    library.toggleLike(id);
    expect(await library.deleteFiles([id])).toMatchObject({ deleted: 1, stillHaveCopies: 1 });
    expect(fs.existsSync(uri!)).toBe(false);
    expect(library.getTrack(id)).toMatchObject({ uri: copy, duplicateOf: null });
    expect(state().liked.has(id)).toBe(true);
    expectStoreToMatchDatabase();
  });

  test('missing songs can be forgotten, which does not touch songs that are there', async () => {
    const [gone, there] = [byTitle('Song 1').id, byTitle('Song 2').id];
    library.toggleLike(gone);
    fs.rmSync(byTitle('Song 1').uri!);
    await library.rescan();
    expect(library.getTrack(gone)).toMatchObject({ uri: null });
    expect(playlist(LIKED).trackIds).toEqual([gone]);

    library.forgetMissing([gone, there]);
    expect(library.getTrack(gone)).toBeUndefined();
    expect(titles()).toEqual(['Song 2', 'Song 3', 'Song 4']);
    expect(playlist(LIKED).trackIds).toEqual([]);
    expect(reloaded().tracks.has(gone)).toBe(false);
  });

  test('a second copy can be listed as a song of its own', async () => {
    putSong('Music/copy.mp3', 1);
    await library.rescan();
    expect(titles()).toHaveLength(4);
    const copy = [...state().tracks.values()].find((track) => track.duplicateOf !== null)!;
    library.keepDuplicates([copy.id]);
    expect(titles().filter((title) => title === 'Song 1')).toHaveLength(2);
    await library.rescan();
    expect(titles()).toHaveLength(5);
  });

  test('sort and custom order survive a restart', () => {
    const order = [3, 1, 4, 2].map((n) => byTitle(`Song ${n}`).id);
    library.setSort({ by: 'duration', descending: true });
    startApp();
    expect(state().sort).toEqual({ by: 'duration', descending: true });
    library.saveOrder(order);
    startApp();
    expect(state().sort).toEqual({ by: 'custom', descending: false });
    const positions = new Map(listed().map((track) => [track.id, track.position]));
    expect(order.map((id) => positions.get(id))).toEqual([0, 1, 2, 3]);

    db.exec(`UPDATE settings SET value = '{"by":"mood"}' WHERE key = 'library.sort'`);
    startApp();
    expect(state().sort).toEqual({ by: 'title', descending: false });
  });
});

describe('playlists', () => {
  test('create, rename, fill, reorder, empty and delete', async () => {
    for (let i = 1; i <= 4; i++) putSong(`Music/${i}.mp3`, i);
    await addFolder('Music');
    const [a, b, c, d] = [1, 2, 3, 4].map((n) => byTitle(`Song ${n}`).id) as [
      number,
      number,
      number,
      number,
    ];
    const id = library.createPlaylist('  Road trip ', [a, b]);
    expect(playlist(id)).toMatchObject({ name: 'Road trip', trackIds: [a, b] });
    library.renamePlaylist(id, 'Night drive');
    expect(library.addToPlaylist(id, [b, c, d])).toBe(2);
    library.setPlaylistTracks(id, [d, b, c, a]);
    library.removeFromPlaylist(id, [b]);
    expect(playlist(id)).toMatchObject({ name: 'Night drive', trackIds: [d, c, a] });
    // Undo puts a removed song back where it was.
    library.setPlaylistTracks(id, [d, b, c, a]);
    expect(playlist(id).trackIds).toEqual([d, b, c, a]);
    startApp();
    expect(playlist(id).trackIds).toEqual([d, b, c, a]);
    library.deletePlaylist(id);
    expect(state().playlists.map((list) => list.name)).toEqual(['Liked Songs']);
    expect(titles()).toHaveLength(4);
    expectStoreToMatchDatabase();
  });

  test('liking', async () => {
    putSong('Music/1.mp3', 1);
    await addFolder('Music');
    const { id } = byTitle('Song 1');
    library.toggleLike(id);
    expect(playlist(LIKED).trackIds).toEqual([id]);
    library.toggleLike(id);
    expect(state().liked.size).toBe(0);
  });
});

describe('sources', () => {
  test('removing a folder removes its songs but no files, and spares songs found elsewhere', async () => {
    const kept = putSong('A/1.mp3', 1);
    putSong('A/2.mp3', 2);
    const copy = putSong('B/1 again.mp3', 1);
    await addFolder('A');
    await addFolder('B');
    const { id } = byTitle('Song 1');
    const list = library.createPlaylist('Mix', [id, byTitle('Song 2').id]);

    const source = state().sources.find((candidate) => candidate.name === 'A')!;
    library.removeSource(source.id);
    expect(titles()).toEqual(['Song 1']);
    expect(library.getTrack(id)).toMatchObject({ uri: copy, duplicateOf: null });
    expect(playlist(list).trackIds).toEqual([id]);
    expect(fs.existsSync(kept)).toBe(true);
    expect(loadSources(db).map((row) => row.name)).toEqual(['B']);
    expectStoreToMatchDatabase();
  });

  test('imported files are copies, which go with their source together with their covers', async () => {
    const original = platform.put('id3v23-cover.mp3', 'Downloads/song.mp3');
    const summary = await library.importFiles([original, original, '/nowhere.mp3']);
    expect(summary).toMatchObject({ added: 1, duplicates: 1 });
    expect(summary!.failures).toHaveLength(1);
    const [track] = listed();
    expect(track!.uri).toMatch(/^songs\//);
    expect(platform.covers.size).toBe(1);
    fs.rmSync(original);
    await library.rescan();
    expect(listed()).toHaveLength(1);

    library.removeSource(state().sources[0]!.id);
    expect(state().tracks.size).toBe(0);
    expect(fs.readdirSync(path.join(platform.root, 'songs'))).toEqual([]);
    expect(platform.covers.size).toBe(0);
  });
});

describe('together with the player', () => {
  const current = () => {
    const entry = currentEntry(usePlayer.getState().queue);
    return entry && library.getTrack(entry.trackId)?.title;
  };
  const playAll = () => {
    const ids = listed().sort((a, b) => a.id - b.id).map((track) => track.id);
    player.playList(ids, { kind: 'library', title: 'All songs' });
    device.settle();
  };

  beforeEach(async () => {
    for (let i = 1; i <= 3; i++) {
      device.files.set(putSong(`Music/${i}.mp3`, i), { duration: 100 });
    }
    await addFolder('Music');
    playAll();
    device.advance(10);
  });

  test('removing the song that is playing goes on with the next', () => {
    library.setStatus([byTitle('Song 1').id], 'removed');
    device.settle();
    expect(current()).toBe('Song 2');
    expect(usePlayer.getState().playing).toBe(true);
  });

  test('hiding the song that is playing lets it finish', () => {
    library.setStatus([byTitle('Song 1').id], 'hidden');
    device.advance(10);
    expect(current()).toBe('Song 1');
    expect(device.sound).toHaveLength(1);
  });

  test('renaming a file during playback does not interrupt it, nor does a play being counted', async () => {
    const { id } = byTitle('Song 1');
    const moved = path.join(platform.root, 'Music/one.mp3');
    fs.renameSync(path.join(platform.root, 'Music/1.mp3'), moved);
    device.files.set(moved, { duration: 100 });
    expect(await library.rescan()).toMatchObject({ added: 0, moved: 1, missing: 0 });
    device.advance(30);
    expect(device.sound).toHaveLength(1);
    expect(library.getTrack(id)).toMatchObject({ uri: moved, playCount: 1 });
  });

  test('deleting the file that is playing', async () => {
    await library.deleteFiles([byTitle('Song 1').id, byTitle('Song 2').id]);
    device.settle();
    expect(current()).toBe('Song 3');
    await library.deleteFiles([byTitle('Song 3').id]);
    device.settle();
    expect(current()).toBeUndefined();
    expect(device.lockScreen).toBeNull();
  });

  test('removing the last folder empties the player', () => {
    library.removeSource(state().sources[0]!.id);
    expect(usePlayer.getState()).toMatchObject({ playing: false, position: 0 });
    expect(current()).toBeUndefined();
  });
});

test('whatever the user does, the screen shows what a restart would show', async () => {
  for (let i = 1; i <= 8; i++) putSong(`A/${i}.mp3`, i);
  for (const i of [2, 5, 9, 10]) putSong(`B/${i}.mp3`, i);
  await addFolder('A');
  await addFolder('B');
  library.createPlaylist('One');
  library.createPlaylist('Two', listed().map((track) => track.id));

  // Now and then one that no longer exists, as in a selection made before a scan.
  const GONE = 9999;
  const pick = (ids: readonly number[], n: number) => (n % 9 === 8 ? GONE : (ids[n % ids.length] ?? GONE));
  const anyTrack = (n: number) => pick([...state().tracks.keys()], n);
  const anyList = (n: number) => pick(state().playlists.map(({ id }) => id), n);
  let serial = 100;
  const ACTIONS: ((a: number, b: number) => unknown)[] = [
    (a) => library.toggleLike(anyTrack(a)),
    (a, b) => library.setStatus([anyTrack(a), anyTrack(b)], 'hidden'),
    (a) => library.setStatus([anyTrack(a)], 'removed'),
    (a, b) => library.setStatus([anyTrack(a), anyTrack(b)], 'active'),
    (a, b) => library.editTrack(anyTrack(a), { title: b % 3 === 0 ? null : `Title ${b}` }),
    (a, b) => library.addToPlaylist(anyList(a), [anyTrack(b), anyTrack(a)]),
    (a, b) => library.removeFromPlaylist(anyList(a), [anyTrack(b)]),
    (a, b) =>
      library.setPlaylistTracks(anyList(a), [...(playlist(anyList(a))?.trackIds ?? []), anyTrack(b)].reverse()),
    (a, b) => library.createPlaylist(`List ${a}`, [anyTrack(b)]),
    (a) => library.deletePlaylist(anyList(a)),
    (a) => library.keepDuplicates([anyTrack(a)]),
    (a) => library.deleteFiles([anyTrack(a)]),
    (a) => library.recordPlay(anyTrack(a)),
    () => library.saveOrder([...state().tracks.keys()].reverse()),
    (a) => void putSong(`${a % 2 ? 'A' : 'B'}/${++serial}.mp3`, a % 12),
    (a) => {
      const uri = library.getTrack(anyTrack(a))?.uri;
      if (uri && fs.existsSync(uri)) fs.renameSync(uri, path.join(platform.root, a % 2 ? 'A' : 'B', `${++serial}.mp3`));
    },
    () => library.rescan(),
    () => library.rescan(),
  ];
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(fc.nat(ACTIONS.length - 1), fc.nat(50), fc.nat(50)), { maxLength: 12 }),
      async (steps) => {
        for (const [action, a, b] of steps) await ACTIONS[action]!(a, b);
        expectStoreToMatchDatabase();
        // Every listed song can be opened, and no original points to another copy.
        await library.rescan();
        for (const track of listed()) expect(fs.existsSync(track.uri!)).toBe(true);
        for (const { duplicateOf } of state().tracks.values()) {
          if (duplicateOf !== null) expect(library.getTrack(duplicateOf)?.duplicateOf).toBeNull();
        }
      }
    ),
    { numRuns: 150, seed: SEED }
  );
}, 60_000);

test('adding the same folder twice keeps one source', async () => {
  putSong('Music/1.mp3', 1);
  await addFolder('Music');
  expect(await addFolder('Music')).toMatchObject({ added: 0, duplicates: 0 });
  expect(loadSources(db)).toHaveLength(1);
  expect(addSource(db, loadSources(db)[0]!).id).toBe(loadSources(db)[0]!.id);
});
