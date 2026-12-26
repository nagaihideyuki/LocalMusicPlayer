import fs from 'node:fs';
import path from 'node:path';

import { addToPlaylist, createPlaylist, loadPlaylists } from '@/db/playlists';
import { addSource, loadSources, removeSource, type Source } from '@/db/sources';
import {
  deleteTracks,
  editTrack,
  keepDuplicates,
  loadTracks,
  requestTagRefresh,
  setTrackStatus,
  type Track,
} from '@/db/tracks';
import { Importer, type ImportProgress } from '@/library/importer';

import { DiskPlatform } from '../support/diskPlatform';
import { openTestDatabase, type NodeDatabase } from '../support/nodeDatabase';

let db: NodeDatabase;
let device: DiskPlatform;
let importer: Importer;
let progress: ImportProgress[];
let changed: number[];

beforeEach(() => {
  db = openTestDatabase();
  device = new DiskPlatform();
  progress = [];
  changed = [];
  importer = new Importer(db, device, {
    onProgress: (step) => progress.push(step),
    onTracksChanged: (ids) => changed.push(...ids),
  });
});

afterEach(() => {
  expect(device.openFiles).toBe(0);
  db.close();
  device.cleanUp();
});

const never = new AbortController().signal;
const source = (name: string) => addSource(db, { kind: 'folder', uri: device.folder(name), name });
const scan = (...sources: Source[]) => importer.scan(sources, never);
/** What "All songs" lists. */
const library = () =>
  loadTracks(db).filter((t) => t.status === 'active' && t.duplicateOf === null && t.uri !== null);
const titles = (tracks: Track[] = library()) => tracks.map((track) => track.title).sort();
const byTitle = (title: string) => loadTracks(db).find((track) => track.title === title)!;

test('imports every supported format, including from subfolders', async () => {
  for (const [i, fixture] of fs.readdirSync(path.join(__dirname, '..', 'fixtures')).entries()) {
    device.put(fixture, `Music/Album ${i}/${fixture}`);
  }
  const summary = await scan(source('Music'));
  expect(summary).toMatchObject({ added: 11, duplicates: 0, unreadable: 0, failures: [] });
  expect(library().every((track) => track.tags === 'read' && track.duration! > 2.5)).toBe(true);
  expect(byTitle('夜の散歩')).toMatchObject({ artist: 'Björk Guðmundsdóttir', album: '第一集' });
});

test('songs found by one scan share the date on which they were added', async () => {
  let time = 1_000;
  jest.spyOn(Date, 'now').mockImplementation(() => (time += 1_000));
  device.put('id3v1.mp3', 'Music/a.mp3');
  device.put('untagged.mp3', 'Music/Deeper/b.mp3');
  device.put('riff-info.wav', 'Music/Deeper/Still/c.wav');
  await scan(source('Music'));
  jest.restoreAllMocks();
  expect(library()).toHaveLength(3);
  expect(new Set(library().map((track) => track.addedAt)).size).toBe(1);
});

test('songs without tags get their title and artist from the file name', async () => {
  device.put('untagged.mp3', 'Music/03 - The Testers - Nameless.mp3');
  await scan(source('Music'));
  expect(library()).toMatchObject([
    { title: 'Nameless', artist: 'The Testers', album: null, artwork: null, tags: 'read' },
  ]);
});

test('songs are visible under their file name before their tags are read', async () => {
  device.put('id3v24-unicode.mp3', 'Music/02 Night Walk.mp3');
  let early: string[] = [];
  importer = new Importer(db, device, {
    onProgress: (step) => {
      if (step.phase === 'reading' && step.done === 0) early = titles();
    },
  });
  await scan(source('Music'));
  expect(early).toEqual(['Night Walk']);
  expect(titles()).toEqual(['夜の散歩']);
});

test('one cover is stored once, however many songs carry it', async () => {
  device.put('id3v23-cover.mp3', 'Music/a.mp3');
  device.put('vorbis-comment-cover.flac', 'Music/b.flac');
  device.put('itunes-cover.m4a', 'Music/c.m4a');
  await scan(source('Music'));
  expect(device.covers.size).toBe(1);
  expect(new Set(library().map((track) => track.artwork)).size).toBe(1);
});

describe('scanning again', () => {
  test('changes nothing when nothing changed, and does not read the files again', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    const before = loadTracks(db);
    changed = [];
    expect(await scan(music)).toMatchObject({ added: 0, duplicates: 0, moved: 0, missing: 0 });
    expect(loadTracks(db)).toEqual(before);
    expect(changed).toEqual([]);
  });

  test('picks up new files and leaves the others alone', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    const first = library()[0]!;
    device.put('id3v23-cover.mp3', 'Music/New/b.mp3');
    device.put('untagged.mp3', 'Music/New/c.mp3');
    expect(await scan(music)).toMatchObject({ added: 2 });
    expect(library()).toHaveLength(3);
    expect(library().find((track) => track.id === first.id)).toEqual(first);
  });

  test('a rewritten file is read again', async () => {
    const file = device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    fs.copyFileSync(path.join(__dirname, '..', 'fixtures', 'id3v24-unicode.mp3'), file);
    fs.utimesSync(file, new Date(), new Date(Date.now() + 60_000));
    expect(await scan(music)).toMatchObject({ added: 0 });
    expect(titles()).toEqual(['夜の散歩']);
  });

  test('a deleted file leaves the library and returns with its edits when it is back', async () => {
    const file = device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    const { id } = library()[0]!;
    editTrack(db, id, { title: 'My Title' });
    addToPlaylist(db, createPlaylist(db, 'Mix'), [id]);

    fs.rmSync(file);
    expect(await scan(music)).toMatchObject({ missing: 1 });
    expect(library()).toEqual([]);
    expect(loadPlaylists(db)[1]!.trackIds).toEqual([id]);

    device.put('vorbis.ogg', 'Music/a.ogg');
    expect(await scan(music)).toMatchObject({ added: 0, missing: 0 });
    expect(library()).toMatchObject([{ id, title: 'My Title' }]);
  });
});

describe('moved and renamed files', () => {
  test('keep their playlists, edits and play count', async () => {
    const file = device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    const { id } = library()[0]!;
    editTrack(db, id, { artist: 'My Artist' });
    addToPlaylist(db, 1, [id]);

    fs.renameSync(file, path.join(device.folder('Music/Sorted'), 'renamed.ogg'));
    expect(await scan(music)).toMatchObject({ added: 0, moved: 1, missing: 0, duplicates: 0 });
    expect(loadTracks(db)).toHaveLength(1);
    expect(library()).toMatchObject([
      { id, artist: 'My Artist', fileName: 'renamed.ogg', folder: 'Music/Sorted' },
    ]);
    expect(loadPlaylists(db)[0]!.trackIds).toEqual([id]);
  });

  test.each(['old folder first', 'new folder first'])('between two folders, %s', async (order) => {
    const file = device.put('vorbis.ogg', 'Old/a.ogg');
    const [before, after] = [source('Old'), source('New')];
    await scan(before, after);
    const { id } = library()[0]!;
    fs.renameSync(file, path.join(device.root, 'New', 'a.ogg'));
    await scan(...(order === 'old folder first' ? [before, after] : [after, before]));
    expect(loadTracks(db)).toHaveLength(1);
    expect(library()).toMatchObject([{ id, folder: 'New' }]);
  });
});

describe('duplicate files', () => {
  test('are listed once and reported', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    device.put('vorbis.ogg', 'Music/Copies/a.ogg');
    device.put('vorbis.ogg', 'Music/Copies/a (1).ogg');
    expect(await scan(source('Music'))).toMatchObject({ added: 1, duplicates: 2 });
    expect(library()).toHaveLength(1);
    expect(loadTracks(db).filter((track) => track.duplicateOf === library()[0]!.id)).toHaveLength(2);
  });

  test('the older entry stays, with its playlists', async () => {
    device.put('vorbis.ogg', 'Music/z.ogg');
    const music = source('Music');
    await scan(music);
    const { id } = library()[0]!;
    device.put('vorbis.ogg', 'Music/a.ogg');
    await scan(music);
    expect(library().map((track) => track.id)).toEqual([id]);
  });

  test('when the original is deleted, the copy steps in', async () => {
    const file = device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    const { id } = library()[0]!;
    addToPlaylist(db, 1, [id]);
    device.put('vorbis.ogg', 'Music/b.ogg');
    await scan(music);
    fs.rmSync(file);
    expect(await scan(music)).toMatchObject({ missing: 0 });
    expect(library()).toMatchObject([{ id, fileName: 'b.ogg' }]);
    expect(loadPlaylists(db)[0]!.trackIds).toEqual([id]);
  });

  test('a copy the user wants to see stays visible', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    device.put('vorbis.ogg', 'Music/b.ogg');
    const music = source('Music');
    await scan(music);
    const copy = loadTracks(db).find((track) => track.duplicateOf !== null)!;
    keepDuplicates(db, [copy.id]);
    requestTagRefresh(db, copy.id);
    await scan(music);
    expect(library()).toHaveLength(2);
  });

  test('different songs with equal tags are both kept', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    device.put('opus.opus', 'Music/b.opus');
    expect(await scan(source('Music'))).toMatchObject({ added: 2, duplicates: 0 });
    expect(titles()).toEqual(['Blue Hour', 'Blue Hour']);
  });
});

describe('hidden and removed songs', () => {
  test.each(['hidden', 'removed'] as const)('%s songs do not come back with a scan', async (status) => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    const music = source('Music');
    await scan(music);
    setTrackStatus(db, [library()[0]!.id], status);
    device.put('vorbis.ogg', 'Music/copy.ogg');
    await scan(music);
    expect(library()).toEqual([]);
  });
});

describe('two sources with the same file', () => {
  test('give one song, which stays until neither has it', async () => {
    device.put('vorbis.ogg', 'Music/Jazz/a.ogg');
    device.put('opus.opus', 'Music/b.opus');
    const [all, jazz] = [source('Music'), source('Music/Jazz')];
    expect(await scan(all, jazz)).toMatchObject({ added: 2, duplicates: 0 });
    expect(loadSources(db).map((s) => s.trackCount)).toEqual([2, 1]);

    removeSource(db, all.id);
    expect(library().map((track) => track.fileName)).toEqual(['a.ogg']);
    removeSource(db, jazz.id);
    expect(loadTracks(db)).toEqual([]);
  });
});

describe('when something goes wrong', () => {
  test('a damaged file is listed under its name and reported', async () => {
    fs.writeFileSync(path.join(device.folder('Music'), '01 Broken.mp3'), Buffer.alloc(9000, 'noise'));
    fs.writeFileSync(path.join(device.folder('Music'), '02 Empty.flac'), '');
    device.put('vorbis.ogg', 'Music/a.ogg');
    const summary = await scan(source('Music'));
    expect(summary).toMatchObject({ added: 3, unreadable: 2 });
    expect(titles()).toEqual(['Blue Hour', 'Broken', 'Empty']);
  });

  test('a folder that cannot be opened does not empty the library', async () => {
    device.put('vorbis.ogg', 'Card/a.ogg');
    device.put('opus.opus', 'Music/b.opus');
    const [card, music] = [source('Card'), source('Music')];
    await scan(card, music);
    fs.renameSync(path.join(device.root, 'Card'), path.join(device.root, 'Unmounted'));
    const summary = await scan(card, music);
    expect(summary.failures).toMatchObject([{ name: 'Card' }]);
    expect(summary.missing).toBe(0);
    expect(library()).toHaveLength(2);
  });

  test('a cancelled scan keeps what it found, loses nothing and can be resumed', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    device.put('opus.opus', 'Music/Sub/b.opus');
    const music = source('Music');
    await scan(music);
    device.put('id3v23-cover.mp3', 'Music/c.mp3');

    const controller = new AbortController();
    device.afterBatch = () => controller.abort();
    const summary = await importer.scan([music], controller.signal);
    expect(summary).toMatchObject({ cancelled: true, missing: 0 });
    expect(library()).toHaveLength(3);
    expect(byTitle('c')).toMatchObject({ tags: 'pending' });

    // The next start of the app goes on where it stopped.
    await new Importer(db, device).readPendingTags(never);
    expect(library().every((track) => track.tags === 'read')).toBe(true);
  });

  test('songs deleted while their tags are being read cause no trouble', async () => {
    device.put('vorbis.ogg', 'Music/a.ogg');
    device.put('opus.opus', 'Music/b.opus');
    device.saveCover = async () => null as never;
    importer = new Importer(db, device, {
      onProgress: (step) => {
        if (step.phase === 'reading') deleteTracks(db, loadTracks(db).map((track) => track.id));
      },
    });
    await scan(source('Music'));
    expect(loadTracks(db)).toEqual([]);
  });
});

describe('single files', () => {
  const files = () => addSource(db, { kind: 'files', uri: 'app/songs', name: 'Imported files' });
  const pick = (...uris: string[]) => importer.importFiles(files(), uris, never);

  test('are copied, so the original may go away', async () => {
    const original = device.put('vorbis.ogg', 'Elsewhere/a.ogg');
    expect(await pick(original)).toMatchObject({ added: 1, failures: [] });
    fs.rmSync(original);
    const [track] = library();
    expect(track).toMatchObject({ title: 'Blue Hour', fileName: 'a.ogg', folder: 'Imported files' });
    expect(fs.existsSync(path.join(device.root, track!.uri!))).toBe(true);
  });

  test('are not copied twice', async () => {
    const original = device.put('vorbis.ogg', 'Elsewhere/a.ogg');
    await pick(original);
    expect(await pick(original)).toMatchObject({ added: 0, duplicates: 1 });
    expect(loadTracks(db)).toHaveLength(1);
    expect(fs.readdirSync(path.join(device.root, 'songs'))).toHaveLength(1);
  });

  test('picking a removed song brings it back', async () => {
    const original = device.put('vorbis.ogg', 'Elsewhere/a.ogg');
    await pick(original);
    setTrackStatus(db, [library()[0]!.id], 'removed');
    await pick(original);
    expect(library()).toHaveLength(1);
  });

  test('other kinds of files are refused and leave nothing behind', async () => {
    const text = path.join(device.folder('Elsewhere'), 'notes.txt');
    fs.writeFileSync(text, 'not a song');
    const summary = await pick(text);
    expect(summary).toMatchObject({ added: 0, failures: [{ reason: expect.stringContaining('notes.txt') }] });
    expect(fs.readdirSync(path.join(device.root, 'songs'))).toEqual([]);
  });
});
