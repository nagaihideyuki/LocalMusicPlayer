import * as fc from 'fast-check';

import { ExpoAudioEngine } from '@/audio/ExpoAudioEngine';
import { PlayerController } from '@/audio/PlayerController';
import { currentEntry, previousEntries, upcomingEntries, type QueueContext } from '@/audio/queue';
import { writeSetting } from '@/db/settings';
import type { Track } from '@/db/tracks';
import { STOPPED, usePlayer } from '@/stores/playerStore';

import { FakeAudioDevice, type FakeFile } from '../support/fakeAudio';
import { openTestDatabase, type NodeDatabase } from '../support/nodeDatabase';
import { SEED, seededRandom } from '../support/random';

let device: FakeAudioDevice;

const mockCreatePlaylist = (options: never) => device.createPlaylist(options);
jest.mock('expo-audio', () => ({
  createAudioPlaylist: (options: never) => mockCreatePlaylist(options),
  setAudioModeAsync: async () => {},
}));

const ALL_SONGS: QueueContext = { kind: 'library', title: 'All songs' };
const uriOf = (id: number) => `file:///${id}.mp3`;

let db: NodeDatabase;
let tracks: Map<number, Track>;
let player: PlayerController;
let played: number[];
let problems: string[];

function makeTrack(id: number, change: Partial<Track> = {}): Track {
  return {
    ...{ id, title: `Song ${id}`, artist: `Artist ${id}`, album: null, duration: 100, artwork: null },
    ...{ uri: uriOf(id), fileName: `${id}.mp3`, folder: 'Music', size: 1, addedAt: 0, position: id },
    ...{ status: 'active', duplicateOf: null, tags: 'read', edited: false, playCount: 0 },
    ...{ lastPlayedAt: null, sortTitle: '', sortArtist: '', searchText: '' },
    ...change,
  };
}

function startApp() {
  // A process that ends takes its players with it.
  for (const playlist of device.playlists) if (!playlist.isReleased) playlist.release();
  usePlayer.setState(STOPPED, true);
  player = new PlayerController(
    new ExpoAudioEngine(device.platform === 'ios'),
    {
      getTrack: (id) => tracks.get(id),
      resolveUri: (path) => (path.startsWith('file:') ? path : `file:///app/${path}`),
      recordPlay: (id) => {
        // Written like in the real library, so that it fails when the storage is full.
        writeSetting(db, 'last played', String(id));
        played.push(id);
      },
    },
    db
  );
  player.onProblem = (message) => problems.push(message);
}

function setUp(platform: 'android' | 'ios' = 'android', files: Record<number, Partial<FakeFile>> = {}) {
  device = new FakeAudioDevice(platform);
  jest.spyOn(Date, 'now').mockImplementation(() => device.now);
  db = openTestDatabase();
  tracks = new Map();
  played = [];
  problems = [];
  for (let id = 1; id <= 12; id++) {
    tracks.set(id, makeTrack(id));
    device.files.set(uriOf(id), { duration: 100, ...files[id] });
  }
  startApp();
}

beforeEach(() => setUp());
afterEach(() => {
  db.close();
  jest.restoreAllMocks();
});

const play = (trackIds: number[], startIndex = 0) => {
  player.playList(trackIds, ALL_SONGS, { startIndex });
  device.settle();
};
/** Lets promises finish and events arrive. */
const settle = async () => {
  await null;
  device.settle();
};
const state = () => usePlayer.getState();
const current = () => currentEntry(state().queue)?.trackId;
const entryOf = (trackId: number) => state().queue.entries.find((e) => e.trackId === trackId)!.id;
/** The songs heard so far, each with the seconds it was heard for. */
const heard = () =>
  device.sound.map(({ uri, from, to }) => [Number(/(\d+)\.mp3/.exec(uri)![1]), to - from]);
const lockScreen = () => device.lockScreen?.metadata.title;

describe('playing', () => {
  test('songs follow each other by themselves, and everything on screen follows them', () => {
    play([1, 2, 3]);
    expect(state()).toMatchObject({ playing: true, position: 0, duration: 100 });
    device.advance(42);
    expect(state().position).toBe(42);
    device.advance(68);
    expect(heard()).toEqual([[1, 100], [2, 10]]);
    expect(current()).toBe(2);
    expect(state().position).toBe(10);
    expect(lockScreen()).toBe('Song 2');
  });

  test('songs kept inside the app are opened by their full address', () => {
    device.files.set('file:///app/songs/13.mp3', { duration: 100 });
    tracks.set(13, makeTrack(13, { uri: 'songs/13.mp3' }));
    play([13]);
    device.advance(5);
    expect(heard()).toEqual([[13, 5]]);
  });

  test('goes on for hours while the app is asleep, then the screen catches up', () => {
    play([1, 2, 3, 4, 5]);
    // The player holds three songs ahead. Real phones wake the app at every change of song.
    device.advance(310, { asleep: true });
    expect(heard()).toEqual([[1, 100], [2, 100], [3, 100], [4, 10]]);
    expect(current()).toBe(4);
    expect(lockScreen()).toBe('Song 4');
    device.advance(100);
    expect(current()).toBe(5);
  });

  test('at the end of the queue it returns to the first song and waits', () => {
    play([1, 2]);
    device.advance(500);
    expect(heard()).toEqual([[1, 100], [2, 100]]);
    expect(state()).toMatchObject({ playing: false, position: 0 });
    expect(current()).toBe(1);
    player.play();
    device.advance(5);
    expect(heard().at(-1)).toEqual([1, 5]);
  });

  test('adding a song after the end does not start the music by itself', () => {
    play([1]);
    device.advance(150);
    player.addToQueue([2]);
    device.advance(50);
    expect(heard()).toEqual([[1, 100]]);
    expect(state().playing).toBe(false);
  });

  test('songs whose file is missing are left out from the start', () => {
    tracks.set(2, makeTrack(2, { uri: null }));
    play([1, 2, 3], 2);
    expect(current()).toBe(3);
    expect(state().queue.entries.map((entry) => entry.trackId)).toEqual([1, 3]);
  });

  test('the player never holds more than a few songs, however long the list', () => {
    for (let id = 100; id < 5100; id++) {
      tracks.set(id, makeTrack(id));
      device.files.set(uriOf(id), { duration: 100 });
    }
    play([...tracks.keys()], 2500);
    device.advance(1000);
    expect(state().queue.entries).toHaveLength(5012);
    expect(device.active!.uris).toHaveLength(6);
  });
});

describe('the buttons', () => {
  test('next and previous', () => {
    play([1, 2, 3]);
    device.advance(10);
    player.next();
    device.advance(2);
    expect(current()).toBe(2);
    player.previous();
    device.advance(10);
    expect(current()).toBe(1);
    // Later in a song, "previous" means from the start.
    player.previous();
    device.advance(1);
    expect(current()).toBe(1);
    expect(heard()).toEqual([[1, 10], [2, 2], [1, 10], [1, 1]]);
  });

  test('pause and play go on at the same place', () => {
    play([1, 2]);
    device.advance(30);
    player.toggle();
    device.advance(60);
    expect(state()).toMatchObject({ playing: false, position: 30 });
    player.toggle();
    device.advance(10);
    expect(heard()).toEqual([[1, 40]]);
  });

  test('seeking', async () => {
    play([1, 2]);
    device.advance(10);
    player.seekTo(95);
    expect(state().position).toBe(95);
    await settle();
    expect(state().position).toBe(95);
    device.advance(6);
    expect(current()).toBe(2);
    player.seekTo(-4);
    expect(state().position).toBe(0);
    player.seekTo(999);
    await settle();
    device.advance(1);
    expect(state()).toMatchObject({ playing: false, position: 0 });
  });

  test('30 quick taps on "next" play only the last song', () => {
    const list = Array.from({ length: 40 }, (_, i) => 100 + i);
    for (const id of list) {
      tracks.set(id, makeTrack(id));
      device.files.set(uriOf(id), { duration: 100 });
    }
    play(list);
    for (let tap = 0; tap < 30; tap++) player.next();
    device.advance(3);
    expect(current()).toBe(130);
    expect(state()).toMatchObject({ playing: true, position: 3 });
    expect(heard()).toEqual([[130, 3]]);
    expect(device.playlists).toHaveLength(1);
  });

  test('quick taps on different songs play only the last one', () => {
    for (const index of [3, 9, 0, 7, 11, 5]) player.playList([...tracks.keys()], ALL_SONGS, { startIndex: index });
    device.advance(3);
    expect(heard()).toEqual([[6, 3]]);
    expect(state()).toMatchObject({ playing: true, position: 3 });
  });

  /** Lets half a second pass without telling the app. */
  const passUnnoticed = () => {
    device.now += 500;
    device.active!.tick(0.5);
  };

  test('a song started at the moment the queue ends is not stopped by the old end', () => {
    play([1]);
    device.advance(99.5);
    passUnnoticed();
    player.playList([2], ALL_SONGS);
    device.advance(5);
    expect(heard()).toEqual([[1, 100], [2, 5]]);
    expect(state().playing).toBe(true);
  });

  test('a tap on "next" at the moment a song ends skips one song, not two', () => {
    play([1, 2, 3]);
    device.advance(99.5);
    passUnnoticed();
    player.next();
    device.settle();
    expect(current()).toBe(2);
    expect(device.active!.currentUri).toBe(uriOf(2));
  });
});

describe('changing the queue never interrupts the music', () => {
  test.each<[string, () => void, number[]]>([
    ['play next', () => player.playNext([9, 8]), [9, 8, 4, 5]],
    ['add to queue', () => player.addToQueue([9]), [9, 4, 5]],
    ['move a later song up', () => player.moveInQueue(4, 3), [5, 4]],
    ['move an earlier song behind the current one', () => player.moveInQueue(0, 3), [4, 1, 5]],
    ['remove the next song', () => player.removeFromQueue(entryOf(4)), [5]],
    ['remove an earlier song', () => player.removeFromQueue(entryOf(2)), [4, 5]],
    ['clear the rest', () => player.clearUpcoming(), []],
  ])('%s', (_, change, upNext) => {
    play([1, 2, 3, 4, 5], 2);
    device.advance(20);
    change();
    device.advance(20);
    expect(heard()).toEqual([[3, 40]]);
    device.advance(60 + upNext.length * 100);
    expect(heard().slice(1).map(([id]) => id)).toEqual(upNext);
  });

  test('shuffle on and off, and repeat', () => {
    play([1, 2, 3, 4, 5], 2);
    device.advance(10);
    player.toggleShuffle();
    device.advance(10);
    player.toggleShuffle();
    device.advance(10);
    for (let i = 0; i < 3; i++) player.cycleRepeat();
    device.advance(10);
    expect(heard()).toEqual([[3, 40]]);
    device.advance(260);
    expect(heard().map(([id]) => id)).toEqual([3, 4, 5]);
  });
});

describe('removing the song that is playing', () => {
  test('goes on with the next one', () => {
    play([1, 2, 3]);
    device.advance(10);
    player.removeFromQueue(entryOf(1));
    device.advance(5);
    expect(heard()).toEqual([[1, 10], [2, 5]]);
    expect(state().queue.entries.map((entry) => entry.trackId)).toEqual([2, 3]);
  });

  test('while paused, the next one waits', () => {
    play([1, 2, 3]);
    device.advance(10);
    player.pause();
    player.removeFromQueue(entryOf(1));
    device.advance(5);
    expect(state()).toMatchObject({ playing: false, position: 0 });
    expect(current()).toBe(2);
    player.play();
    device.advance(5);
    expect(heard()).toEqual([[1, 10], [2, 5]]);
  });

  test('stops when it was the last one', () => {
    play([1, 2], 1);
    device.advance(10);
    player.removeFromQueue(entryOf(2));
    device.advance(20);
    expect(heard()).toEqual([[2, 10]]);
    expect(state().playing).toBe(false);
    expect(current()).toBe(1);
  });

  test('empties the player when it was the only one', () => {
    play([1]);
    device.advance(10);
    player.removeFromQueue(entryOf(1));
    device.advance(10);
    expect(state()).toMatchObject({ playing: false, position: 0, duration: 0 });
    expect(current()).toBeUndefined();
    expect(device.lockScreen).toBeNull();
    expect(device.active).toBeUndefined();
    play([2]);
    device.advance(5);
    expect(heard()).toEqual([[1, 10], [2, 5]]);
    expect(lockScreen()).toBe('Song 2');
  });
});

describe('repeat', () => {
  test('one: the song repeats until "next" is pressed', () => {
    play([1, 2, 3]);
    player.cycleRepeat();
    player.cycleRepeat();
    expect(state().queue.repeat).toBe('one');
    device.advance(250);
    expect(heard()).toEqual([[1, 100], [1, 100], [1, 50]]);
    player.next();
    device.advance(150);
    expect(heard().slice(3)).toEqual([[2, 100], [2, 50]]);
  });

  test('all: the list starts over, also with a single song', () => {
    play([1, 2]);
    player.cycleRepeat();
    device.advance(450);
    expect(heard().map(([id]) => id)).toEqual([1, 2, 1, 2, 1]);
    play([3]);
    device.advance(250);
    player.next();
    device.advance(10);
    expect(heard().slice(5)).toEqual([[3, 100], [3, 100], [3, 50], [3, 10]]);
  });
});

describe('outside the app', () => {
  test('buttons on the lock screen and headset change song and screen', () => {
    play([1, 2, 3, 4], 1);
    device.advance(10);
    device.active!.pressNext();
    device.settle();
    expect(current()).toBe(3);
    expect(lockScreen()).toBe('Song 3');
    device.active!.pressPrevious();
    device.active!.pressPrevious();
    device.settle();
    expect(current()).toBe(1);
    device.active!.pause();
    device.settle();
    expect(state().playing).toBe(false);
    device.active!.play();
    device.settle();
    expect(state().playing).toBe(true);
  });

  test('a phone call pauses the music, which goes on afterwards', () => {
    play([1, 2]);
    device.advance(10);
    device.loseFocus();
    device.advance(60);
    expect(state()).toMatchObject({ playing: false, position: 10 });
    device.regainFocus();
    device.advance(10);
    expect(state()).toMatchObject({ playing: true, position: 20 });
    expect(heard()).toEqual([[1, 20]]);
  });

  test('during a call the play button does not pretend to play', () => {
    play([1, 2]);
    device.advance(10);
    device.loseFocus();
    device.settle();
    player.play();
    device.settle();
    expect(state().playing).toBe(false);
  });
});

describe('songs that cannot be played', () => {
  test('are skipped with a message, and the music stays alive in the background', () => {
    setUp('android', { 2: { brokenAt: 0 } });
    play([1, 2, 3]);
    device.advance(110);
    expect(heard()).toEqual([[1, 100], [3, 10]]);
    expect(problems).toEqual(['“Song 2” could not be played and was skipped.']);
    expect(lockScreen()).toBe('Song 3');
    expect(device.lockScreen!.owner).toBe(device.active);
    // Ending the foreground service here would allow Android to kill the app.
    expect(device.serviceStops).toBe(0);
    // The broken players are cleaned up once the new one is running.
    expect(device.playlists.filter((playlist) => !playlist.isReleased)).toHaveLength(1);
  });

  test('a deleted file earlier in the list does not matter', () => {
    device.loadsAtOnce = true;
    device.files.delete(uriOf(1));
    play([1, 2, 3], 1);
    device.advance(5);
    expect(heard()).toEqual([[2, 5]]);
    expect(problems).toEqual([]);
  });

  test('a passing fault gets a second try at the same place', () => {
    setUp('android', { 1: { brokenAt: 30 } });
    play([1, 2]);
    device.advance(29.5);
    device.active!.tick(0.5);
    device.files.set(uriOf(1), { duration: 100 });
    device.settle();
    device.advance(20);
    expect(heard()).toEqual([[1, 30], [1, 20]]);
    expect(device.sound[1]!.from).toBe(30);
    expect(problems).toEqual([]);
  });

  test('a file that is damaged in the middle plays up to there', () => {
    setUp('android', { 1: { brokenAt: 30 } });
    play([1, 2]);
    device.advance(40);
    expect(heard()).toEqual([[1, 30], [2, 10]]);
    expect(problems).toHaveLength(1);
  });

  test('when nothing can be played it gives up, and works again once the files are back', () => {
    device.files.clear();
    play([1, 2, 3, 4, 5, 6, 7, 8]);
    device.advance(10);
    expect(state().playing).toBe(false);
    expect(problems).toHaveLength(5);
    expect(problems.at(-1)).toContain('storage');
    expect(device.lockScreen).toBeNull();

    for (let id = 1; id <= 8; id++) device.files.set(uriOf(id), { duration: 100 });
    player.play();
    device.advance(5);
    expect(state().playing).toBe(true);
    expect(heard()).toEqual([[5, 5]]);
  });

  test('a single broken song on repeat does not loop forever', () => {
    device.files.clear();
    player.cycleRepeat();
    play([1]);
    device.advance(10);
    expect(state().playing).toBe(false);
  });
});

describe('after a restart', () => {
  test('the queue is back, paused where it was', async () => {
    play([1, 2, 3, 4], 1);
    player.toggleShuffle();
    player.addToQueue([9]);
    device.advance(43);
    player.setVisible(false);
    const { queue } = state();

    startApp();
    expect(state().queue.entries).toEqual([]);
    player.restore();
    expect(state()).toEqual({ queue, playing: false, position: 43, duration: 100 });

    player.play();
    await settle();
    device.advance(7);
    expect(state()).toMatchObject({ playing: true, position: 50 });
    expect(device.sound.at(-1)).toEqual({ uri: uriOf(2), from: 43, to: 50 });
  });

  test('if the app is killed without warning, at most 5 seconds are lost', () => {
    play([1, 2, 3]);
    device.advance(148);
    startApp();
    player.restore();
    expect(current()).toBe(2);
    expect(state().position).toBeGreaterThanOrEqual(43);
  });

  test('a song that is gone is replaced by the one after it', () => {
    play([1, 2, 3], 1);
    device.advance(43);
    player.save();
    tracks.delete(2);
    startApp();
    player.restore();
    expect(current()).toBe(3);
    expect(state().position).toBe(0);
  });

  test('if the file has gone missing in the meantime, play begins with the next song', () => {
    play([1, 2, 3], 1);
    device.advance(43);
    player.save();
    startApp();
    player.restore();
    tracks.set(2, makeTrack(2, { uri: null }));
    player.refresh();
    expect(current()).toBe(2);
    player.toggle();
    device.advance(5);
    expect(problems).toEqual(['The file of “Song 2” is missing.']);
    expect(heard().at(-1)).toEqual([3, 5]);
  });

  test('damaged data gives an empty player and no crash', () => {
    db.exec(`INSERT INTO settings VALUES ('player.queue', '{oops'), ('player.position', '7')`);
    player.restore();
    expect(state().queue.entries).toEqual([]);
    player.play();
    player.next();
    player.previous();
    player.seekTo(3);
    expect(device.playlists).toEqual([]);
  });
});

describe('counting plays', () => {
  test('a song counts after 30 seconds or half of it, once per time it is played', () => {
    device.files.set(uriOf(2), { duration: 20 });
    tracks.set(2, makeTrack(2, { duration: 20 }));
    play([1, 2, 3]);
    device.advance(29);
    expect(played).toEqual([]);
    device.advance(2);
    expect(played).toEqual([1]);
    device.advance(69 + 9);
    expect(played).toEqual([1]);
    device.advance(2);
    expect(played).toEqual([1, 2]);
  });

  test('skipping and jumping ahead do not count, repeating does', async () => {
    play([1, 2]);
    device.advance(5);
    player.seekTo(80);
    await settle();
    device.advance(5);
    player.next();
    device.advance(5);
    expect(played).toEqual([]);
    player.cycleRepeat();
    player.cycleRepeat();
    device.advance(330);
    expect(played).toEqual([2, 2, 2, 2]);
  });
});

describe('when the library changes', () => {
  test('songs that were removed leave the queue, the current one included', () => {
    play([1, 2, 3, 4]);
    device.advance(10);
    tracks.delete(3);
    tracks.set(1, makeTrack(1, { status: 'removed' }));
    player.refresh();
    device.advance(5);
    expect(state().queue.entries.map((entry) => entry.trackId)).toEqual([2, 4]);
    expect(heard()).toEqual([[1, 10], [2, 5]]);
  });

  test('new titles show up on the lock screen without a break', () => {
    play([1, 2]);
    device.advance(10);
    tracks.set(1, makeTrack(1, { title: 'Better title', artwork: 'covers/a.jpg' }));
    player.refresh();
    device.advance(10);
    expect(device.lockScreen!.metadata).toMatchObject({
      title: 'Better title',
      artworkUrl: 'file:///app/covers/a.jpg',
    });
    expect(heard()).toEqual([[1, 20]]);
  });

  test('a file that looks missing during a scan goes on playing', () => {
    play([1, 2, 3]);
    device.advance(10);
    tracks.set(1, makeTrack(1, { uri: null }));
    player.refresh();
    device.advance(10);
    // The scan finds that it was moved, and that it had been added as song 7 in the meantime.
    tracks.set(1, makeTrack(1));
    player.replaceTrack(7, 1);
    player.refresh();
    device.advance(10);
    expect(heard()).toEqual([[1, 30]]);
  });

  test('a queued song whose file is gone is passed over', () => {
    play([1, 2, 3]);
    device.advance(10);
    tracks.set(2, makeTrack(2, { uri: null }));
    player.refresh();
    device.advance(100);
    expect(heard()).toEqual([[1, 100], [3, 10]]);
    expect(problems).toEqual([]);
  });
});

test('a full storage does not stop the music', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  play([1, 2, 3]);
  const run = jest.spyOn(db, 'run').mockImplementation(() => {
    throw new Error('database or disk is full');
  });
  device.advance(150);
  player.next();
  device.advance(20);
  player.pause();
  player.setVisible(false);
  expect(state().playing).toBe(false);
  player.play();
  device.advance(1);
  expect(heard()).toEqual([[1, 100], [2, 50], [3, 21]]);
  expect(warn).toHaveBeenCalled();

  // With room again, everything is saved that was not.
  run.mockRestore();
  player.pause();
  startApp();
  player.restore();
  expect(current()).toBe(3);
  expect(state().position).toBe(21);
});

test.each(['android', 'ios'] as const)('going back passes over lost songs on %s', (platform) => {
  setUp(platform);
  play([1, 2, 3, 4], 3);
  for (const id of [2, 3]) tracks.set(id, makeTrack(id, { uri: null }));
  player.refresh();
  device.active!.pressPrevious();
  device.advance(1);
  expect(current()).toBe(1);
  expect(heard()).toEqual([[1, 1]]);

  player.jumpTo(entryOf(4));
  device.advance(1);
  player.previous();
  device.advance(1);
  expect(current()).toBe(1);
  expect(heard()).toEqual([[1, 1], [4, 1], [1, 1]]);
  expect(problems).toEqual([]);
});

describe('on iOS', () => {
  beforeEach(() => {
    setUp('ios');
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  test('queue changes do not restart the song, and both directions work', () => {
    play([1, 2, 3, 4, 5], 2);
    device.advance(20);
    player.playNext([9]);
    player.toggleShuffle();
    player.toggleShuffle();
    player.removeFromQueue(entryOf(1));
    device.advance(20);
    expect(heard()).toEqual([[3, 40]]);
    player.next();
    device.advance(5);
    player.next();
    device.advance(1);
    player.previous();
    device.advance(1);
    expect(heard()).toEqual([[3, 40], [9, 5], [4, 1], [9, 1]]);
    player.playList([7, 8], ALL_SONGS, { startIndex: 1 });
    device.advance(3);
    expect(heard().at(-1)).toEqual([8, 3]);
  });

  test('a song that never loads is skipped after a few seconds', () => {
    device.files.delete(uriOf(2));
    play([1, 2, 3]);
    device.advance(105);
    for (let i = 0; i < 2; i++) {
      jest.advanceTimersByTime(5000);
      device.settle();
    }
    device.advance(5);
    expect(heard()).toEqual([[1, 100], [3, 5]]);
    expect(problems).toHaveLength(1);
  });
});

describe('any mix of taps, lock screen buttons, calls and lost files', () => {
  // The timer that watches for songs that do not load on iOS would outlive the test.
  beforeEach(() => void jest.useFakeTimers({ doNotFake: ['Date', 'queueMicrotask', 'setImmediate'] }));
  afterEach(() => jest.useRealTimers());

  type Step = [name: string, a: number, b: number];
  const ACTIONS: Record<string, (a: number, b: number) => void> = {
    playList: (a, b) =>
      player.playList([...tracks.keys()].slice(b % 6), ALL_SONGS, {
        startIndex: a % 3 === 0 ? undefined : a % 6,
        shuffle: a % 5 === 0 ? true : undefined,
      }),
    next: () => player.next(),
    previous: () => player.previous(),
    toggle: () => player.toggle(),
    seek: (a) => player.seekTo(a),
    jump: (a) => {
      const { entries } = state().queue;
      if (entries.length > 0) player.jumpTo(entries[a % entries.length]!.id);
    },
    shuffle: () => player.toggleShuffle(),
    repeat: () => player.cycleRepeat(),
    playNext: (a, b) => player.playNext([1 + (a % 12), 1 + (b % 12)]),
    addToQueue: (a) => player.addToQueue([1 + (a % 12)]),
    move: (a, b) => {
      const { length } = state().queue.entries;
      if (length > 0) player.moveInQueue(a % length, b % length);
    },
    remove: (a) => {
      const { entries } = state().queue;
      if (entries.length > 0) player.removeFromQueue(entries[a % entries.length]!.id);
    },
    clear: () => player.clearUpcoming(),
    listen: (a) => device.advance(a),
    sleep: (a) => device.advance(Math.min(a, 90), { asleep: true }),
    lockScreenNext: () => device.active?.pressNext(),
    lockScreenPrevious: () => device.active?.pressPrevious(),
    lockScreenPause: () => device.active?.pause(),
    lockScreenPlay: () => device.active?.play(),
    callBegins: () => device.loseFocus(),
    callEnds: () => device.regainFocus(),
    fileBreaks: (a) => void device.files.delete(uriOf(1 + (a % 12))),
    fileReturns: (a) => void device.files.set(uriOf(1 + (a % 12)), { duration: 100 }),
    scanLosesFile: (a) => {
      tracks.set(1 + (a % 12), makeTrack(1 + (a % 12), { uri: null }));
      player.refresh();
    },
    scanFindsFile: (a) => {
      tracks.set(1 + (a % 12), makeTrack(1 + (a % 12)));
      player.refresh();
    },
    removeFromLibrary: (a) => {
      tracks.set(1 + (a % 12), makeTrack(1 + (a % 12), { status: 'removed' }));
      player.refresh();
    },
    restart: () => {
      player.setVisible(false);
      startApp();
      player.restore();
    },
  };

  const steps = (names: string[]) =>
    fc.array(
      fc.tuple(fc.constantFrom(...names), fc.nat(110), fc.nat(110), fc.boolean()) as fc.Arbitrary<
        [...Step, boolean]
      >,
      { maxLength: 40 }
    );

  function checkEverythingAgrees() {
    const { queue, playing, position, duration } = state();
    const entry = currentEntry(queue);
    const native = device.active;
    if (!entry) {
      expect(native).toBeUndefined();
      expect(device.lockScreen).toBeNull();
      return;
    }
    expect(position).toBeGreaterThanOrEqual(0);
    if (duration > 0) expect(position).toBeLessThanOrEqual(duration);
    if (!native) {
      expect(playing).toBe(false);
      return;
    }

    expect(playing).toBe(native.isPlaying);
    expect(native.currentUri).toBe(uriOf(entry.trackId));
    const { uris, currentIndex } = native;
    expect(uris.slice(currentIndex + 1)).toEqual(
      upcomingEntries(queue, device.platform === 'ios' ? 5 : 3).map((e) =>
        tracks.get(e.trackId)!.uri === null ? '' : uriOf(e.trackId)
      )
    );
    if (device.platform === 'android') {
      expect(uris.slice(0, currentIndex)).toEqual(
        previousEntries(queue, 2, (e) => tracks.get(e.trackId)!.uri !== null).map((e) =>
          uriOf(e.trackId)
        )
      );
    }
    if (device.lockScreen) {
      expect(device.lockScreen.owner).toBe(native);
      expect(device.lockScreen.metadata.title).toBe(`Song ${entry.trackId}`);
    }
    // Each song that plays is on the lock screen, or Android would end it in the background.
    if (playing) expect(device.lockScreen).not.toBeNull();
  }

  test.each<['android' | 'ios', string[]]>([
    ['android', Object.keys(ACTIONS)],
    // Broken files are found by a timer on iOS, which has a test of its own.
    ['ios', Object.keys(ACTIONS).filter((name) => !name.startsWith('file'))],
  ])('leaves player, queue and screen in agreement on %s', async (platform, names) => {
    let seed = 0;
    await fc.assert(
      fc.asyncProperty(steps(names), fc.boolean(), async (sequence, loadsAtOnce) => {
        db.close();
        jest.restoreAllMocks();
        setUp(platform);
        device.loadsAtOnce = loadsAtOnce;
        jest.spyOn(Math, 'random').mockImplementation(seededRandom(++seed));
        play([1, 2, 3, 4, 5, 6], 2);
        for (const [name, a, b, shouldWait] of sequence) {
          ACTIONS[name]!(a, b);
          await null;
          // Without waiting, the next action hits a player whose news have not arrived yet.
          if (shouldWait) {
            await settle();
            await settle();
            checkEverythingAgrees();
          }
        }
        await settle();
        await settle();
        checkEverythingAgrees();
      }),
      { numRuns: 1500, seed: SEED }
    );
  }, 60_000);
});
