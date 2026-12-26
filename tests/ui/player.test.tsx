import { Phone, type App } from './phone';

let phone: Phone;
beforeEach(() => {
  phone = new Phone();
});
const rethrow = ErrorUtils.getGlobalHandler();
afterEach(() => {
  phone.cleanUp();
  ErrorUtils.setGlobalHandler(rethrow);
});

const uriOf = (title: string) => expect.stringContaining(`/${title}.mp3`);
/** What comes out of the speaker right now. */
const heard = () => (phone.audio.active?.isPlaying ? phone.audio.active.currentUri : null);

const openPlayer = (app: App) => app.tap(/^Open player/);
const openMenu = (app: App, title: string) => app.tap(`More options for ${title}`);

test('the mini player and the full player show the same and do the same', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  expect(app.hasButton(/^Open player/)).toBe(false);

  await app.tap(/^Bravo/);
  expect(app.hasButton('Open player. Bravo, The Testers')).toBe(true);
  expect(heard()).toEqual(uriOf('Bravo'));

  await app.tap('Pause');
  expect(heard()).toBeNull();
  await openPlayer(app);
  expect(app.shows('Bravo')).toBe(true);
  expect(app.hasButton('Play')).toBe(true);

  await app.tap('Play');
  await app.tap('Next song');
  expect(app.shows('Charlie')).toBe(true);
  expect(heard()).toEqual(uriOf('Charlie'));

  await app.tap('Previous song');
  await app.tap('Close player');
  expect(app.hasButton('Open player. Bravo, The Testers')).toBe(true);
  expect(app.hasButton('Pause')).toBe(true);
  await app.tap('Next song');
  expect(app.hasButton('Open player. Charlie, The Testers')).toBe(true);
  expect(heard()).toEqual(uriOf('Charlie'));
});

test('time passes in the full player, and the next song starts by itself', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.tap(/^Alpha/);
  await openPlayer(app);
  await app.listen(42);
  expect(app.shows('0:42')).toBe(true);
  expect(app.shows('1:00')).toBe(true);
  await app.listen(20);
  expect(app.shows('Bravo')).toBe(true);
  expect(app.shows('0:02')).toBe(true);
  expect(phone.audio.sound.map(({ uri, from, to }) => [uri, from, to])).toEqual([
    [uriOf('Alpha'), 0, 60],
    [uriOf('Bravo'), 0, 2],
  ]);
});

test('skipping faster than songs load ends with the right song, and only that one is heard', async () => {
  const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
  const app = await phone.startWithSongs(...titles);
  await app.tap(/^Alpha/);
  await openPlayer(app);
  await app.tapFast('Next song', 6);
  await app.tapFast('Previous song', 2);
  await app.settle();
  await app.listen(1);

  expect(app.shows('Echo')).toBe(true);
  expect(heard()).toEqual(uriOf('Echo'));
  expect(phone.audio.sound.map((sound) => sound.uri)).toEqual([uriOf('Echo')]);
  expect(phone.audio.lockScreen?.metadata.title).toBe('Echo');
});

test('the lock screen, the headset and the app stay in step', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await app.tap(/^Alpha/);
  expect(phone.audio.lockScreen?.metadata).toMatchObject({ title: 'Alpha', artist: 'The Testers' });

  phone.audio.active!.pressNext();
  await app.settle();
  expect(app.hasButton('Open player. Bravo, The Testers')).toBe(true);
  expect(phone.audio.lockScreen?.metadata.title).toBe('Bravo');

  phone.audio.active!.pause();
  await app.settle();
  expect(app.hasButton('Play')).toBe(true);

  await app.tap('Play');
  phone.audio.loseFocus();
  await app.settle();
  expect(app.hasButton('Pause')).toBe(false);
  phone.audio.regainFocus();
  await app.settle();
  expect(app.hasButton('Pause')).toBe(true);
});

test('shuffle and repeat show what they are set to', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await app.tap(/^Alpha/);
  await openPlayer(app);

  await app.tap('Repeat is off');
  await app.tap('Repeats all songs');
  await app.tap('Repeats this song');
  expect(app.hasButton('Repeat is off')).toBe(true);

  expect(app.button('Shuffle').props.accessibilityState).toMatchObject({ selected: false });
  await app.tap('Shuffle');
  expect(app.button('Shuffle').props.accessibilityState).toMatchObject({ selected: true });
  expect(app.shows('Alpha')).toBe(true);
});

describe('"Up next"', () => {
  test('lists what follows and lets songs be added, moved, removed and picked', async () => {
    const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie', 'Delta');
    await app.tap(/^Alpha/);
    await openMenu(app, 'Delta');
    await app.tap('Add to queue');
    await openPlayer(app);
    await app.tap('Up next');
    expect(app.shows('Next in queue')).toBe(true);
    expect(app.shows('Next from All songs')).toBe(true);
    expect(app.movableSongs()).toEqual(['Delta', 'Bravo', 'Charlie', 'Delta']);

    await app.tap('Move Charlie');
    await app.tap('Move up');
    expect(app.movableSongs()).toEqual(['Delta', 'Charlie', 'Bravo', 'Delta']);

    await app.tap('Remove Bravo');
    expect(app.movableSongs()).toEqual(['Delta', 'Charlie', 'Delta']);
    expect(heard()).toEqual(uriOf('Alpha'));

    await app.tap('Charlie');
    expect(heard()).toEqual(uriOf('Charlie'));
    // The song that was queued by hand still has its turn.
    expect(app.movableSongs()).toEqual(['Delta', 'Delta']);

    await app.tap('Clear');
    expect(app.shows('Nothing follows')).toBe(true);
    expect(heard()).toEqual(uriOf('Charlie'));
  });
});

test('removing the song that is playing goes on with the next, and it can be undone', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.tap(/^Alpha/);
  await openPlayer(app);
  await app.tap('Song options');
  await app.tap('Remove from library');
  expect(app.shows('Bravo')).toBe(true);
  expect(heard()).toEqual(uriOf('Bravo'));

  await app.tap('Undo');
  await app.tap('Close player');
  expect(app.songs()).toEqual(['Alpha', 'Bravo']);
});

test('removing the last song that is left closes the player', async () => {
  const app = await phone.startWithSongs('Alpha');
  await app.tap(/^Alpha/);
  await openPlayer(app);
  await app.tap('Song options');
  await app.tap('Remove from library');
  expect(heard()).toBeNull();
  expect(app.shows('No songs yet')).toBe(true);
  expect(app.hasButton(/^Open player/)).toBe(false);
});

test('a file that cannot be played is passed over with a message', async () => {
  const broken = phone.addSong('Broken');
  phone.audio.files.set(broken, { duration: 60, brokenAt: 0 });
  const app = await phone.startWithSongs('Alpha', 'Charlie');
  await app.tap(/^Broken/);
  expect(app.shows('“Broken” could not be played and was skipped.')).toBe(true);
  expect(heard()).toEqual(uriOf('Charlie'));
});

test('after a restart the same song waits at the same place', async () => {
  const before = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await before.tap(/^Bravo/);
  await before.listen(25);
  await before.tap('Pause');
  await before.kill();

  const app = await phone.startApp();
  expect(app.hasButton('Open player. Bravo, The Testers')).toBe(true);
  expect(heard()).toBeNull();
  await openPlayer(app);
  expect(app.shows('0:25')).toBe(true);
  await app.tap('Play');
  await app.listen(5);
  expect(phone.audio.sound).toEqual([{ uri: uriOf('Bravo'), from: 25, to: 30 }]);
  await app.tap('Up next');
  expect(app.movableSongs()).toEqual(['Charlie']);
});

test('with a full storage the music goes on, and a button that fails says why', async () => {
  // Stands in for React Native, which would close the app on an error it is told is fatal.
  const closeApp = jest.fn();
  ErrorUtils.setGlobalHandler((_, isFatal) => isFatal && closeApp());
  jest.spyOn(console, 'warn').mockImplementation(() => {});

  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.tap(/^Alpha/);
  phone.isStorageFull = true;
  await app.tap('Next song');
  await app.tap('Pause');
  await app.tap('Play');
  expect(heard()).toEqual(uriOf('Bravo'));

  await openPlayer(app);
  await app.tap('Like');
  expect(app.shows('That did not work. There is no storage left on this device.')).toBe(true);
  expect(heard()).toEqual(uriOf('Bravo'));
  expect(closeApp).not.toHaveBeenCalled();

  phone.isStorageFull = false;
  await app.tap('Like');
  expect(app.button('Like').props.accessibilityState).toMatchObject({ selected: true });
});
