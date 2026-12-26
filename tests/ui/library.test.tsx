import fs from 'node:fs';

import { Phone, type App } from './phone';

let phone: Phone;
beforeEach(() => {
  phone = new Phone();
});
afterEach(() => phone.cleanUp());

const menu = async (app: App, title: string, choice: string | RegExp) => {
  await app.tap(`More options for ${title}`);
  await app.tap(choice);
};

test('a new library leads to the import and fills up', async () => {
  phone.addSong('Bravo', 'Zed');
  phone.addSong('Alpha', 'Yve');
  phone.disk.put('untagged.mp3', 'Music/03 - The Nameless - No Tags.mp3');
  phone.disk.put('id3v23-cover.mp3', 'Music/Deep/Down/cover.mp3');
  const app = await phone.startApp();
  expect(app.shows('No songs yet')).toBe(true);

  await app.tap('Add music');
  await app.tap(/^Choose a folder/);
  await app.waitFor(() => app.text('4 songs added.'));
  await app.openTab('Songs');
  expect(app.songs()).toEqual(['Alpha', 'Blue Hour', 'Bravo', 'No Tags']);
  expect(app.hasButton(/^No Tags, The Nameless/)).toBe(true);
});

test('searching, filtering and sorting', async () => {
  phone.addSong('Morning', 'Ana', 'First');
  phone.addSong('Evening', 'Ana', 'Second');
  phone.addSong('Noon', 'Ben', 'Third');
  const app = await phone.startWithSongs();
  expect(app.songs()).toEqual(['Evening', 'Morning', 'Noon']);

  await app.type('Search songs, artists, albums', 'ana');
  expect(app.songs()).toEqual(['Evening', 'Morning']);
  await app.type('Search songs, artists, albums', 'xyz');
  expect(app.shows('Nothing found')).toBe(true);
  await app.tap('Show all songs');
  expect(app.songs()).toHaveLength(3);

  await app.tap('Filter by artist');
  await app.tap(/^Ben/);
  expect(app.songs()).toEqual(['Noon']);
  await app.tap('Artist: Ben. Show all');

  await app.tap(/^Sorted by Title/);
  await app.tap(/^Title/);
  expect(app.songs()).toEqual(['Noon', 'Morning', 'Evening']);
  await app.tap(/^Sorted by Title/);
  await app.tap('Artist');
  // Songs of one artist follow the names of their albums.
  expect(app.songs()).toEqual(['Morning', 'Evening', 'Noon']);
  await app.kill();
  expect((await phone.startApp()).songs()).toEqual(['Morning', 'Evening', 'Noon']);
});

test('edited details show everywhere, and the file can have its say again', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.tap(/^Alpha/);
  await menu(app, 'Alpha', 'Edit details');
  await app.type('Title', 'Zulu');
  await app.type('Artist', '');
  phone.isStorageFull = true;
  await app.tap('Save');
  expect(app.shows('The details could not be saved. There is no storage left on this device.')).toBe(true);
  phone.isStorageFull = false;
  await app.tap('Save');
  expect(app.songs()).toEqual(['Bravo', 'Zulu']);
  expect(app.hasButton('Open player. Zulu, Unknown artist')).toBe(true);
  expect(phone.audio.lockScreen?.metadata.title).toBe('Zulu');

  await menu(app, 'Zulu', 'Edit details');
  await app.tap('Use the details stored in the file');
  await app.tap('Save');
  expect(app.songs()).toEqual(['Alpha', 'Bravo']);
  expect(app.hasButton('Open player. Alpha, The Testers')).toBe(true);
});

test('hidden songs leave the list, and come back with "Undo" or from their own screen', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await menu(app, 'Alpha', 'Hide from Songs');
  expect(app.songs()).toEqual(['Bravo', 'Charlie']);
  await app.tap('Undo');
  expect(app.songs()).toEqual(['Alpha', 'Bravo', 'Charlie']);

  await menu(app, 'Bravo', 'Remove from library');
  await app.kill();
  const again = await phone.startApp();
  expect(again.songs()).toEqual(['Alpha', 'Charlie']);
  await again.openTab('Add music');
  await again.tap('Hidden and removed songs');
  expect(again.shows('Bravo')).toBe(true);
  await again.tap('Restore');
  await again.goBack();
  await again.openTab('Songs');
  expect(again.songs()).toEqual(['Alpha', 'Bravo', 'Charlie']);
  expect(fs.readdirSync(phone.disk.folder('Music'))).toHaveLength(3);
});

test('a menu closes the keyboard, which would cover the message with "Undo"', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.type('Search songs, artists, albums', 'a');
  expect(phone.isKeyboardOpen).toBe(true);
  await app.tap(/^Sorted by/);
  expect(phone.isKeyboardOpen).toBe(false);
  await app.tap('Artist');

  await app.type('Search songs, artists, albums', 'alp');
  await menu(app, 'Alpha', 'Hide from Songs');
  expect(phone.isKeyboardOpen).toBe(false);
  expect(app.shows('Undo')).toBe(true);
});

test('several songs at once', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie', 'Delta');
  await app.hold(/^Alpha/);
  await app.press(app.checkbox(/^Charlie/));
  expect(app.shows('2 selected')).toBe(true);
  await app.tap('Remove');
  expect(app.songs()).toEqual(['Bravo', 'Delta']);
  await app.tap('Undo');
  expect(app.songs()).toHaveLength(4);

  await app.hold(/^Bravo/);
  await app.tap('Select all');
  expect(app.shows('4 selected')).toBe(true);
  await app.tap('End selection');
  expect(app.hasButton('More options for Alpha')).toBe(true);
});

describe('deleting a file', () => {
  test('happens only after a clear question', async () => {
    const app = await phone.startWithSongs('Alpha', 'Bravo');
    const files = () => fs.readdirSync(phone.disk.folder('Music')).sort();

    await menu(app, 'Alpha', 'Delete file from device');
    expect(phone.dialog).toMatchObject({
      title: 'Delete the file?',
      message: '“Alpha.mp3” will be deleted from this device. This cannot be undone.',
    });
    expect(files()).toEqual(['Alpha.mp3', 'Bravo.mp3']);
    await app.answer('Cancel');
    expect(files()).toEqual(['Alpha.mp3', 'Bravo.mp3']);
    expect(app.songs()).toEqual(['Alpha', 'Bravo']);

    await menu(app, 'Alpha', 'Delete file from device');
    await app.answer('Delete');
    expect(files()).toEqual(['Bravo.mp3']);
    expect(app.songs()).toEqual(['Bravo']);
  });

  test('that is protected keeps the song and says so', async () => {
    phone.disk.protectedFiles.add(phone.addSong('Alpha'));
    const app = await phone.startWithSongs('Bravo');
    await menu(app, 'Alpha', 'Delete file from device');
    await app.answer('Delete');
    expect(app.shows('1 file could not be deleted.')).toBe(true);
    expect(app.songs()).toEqual(['Alpha', 'Bravo']);
  });
});

test('a second copy of a file is set aside, and can be listed all the same', async () => {
  const original = phone.addSong('Alpha');
  fs.copyFileSync(original, original.replace('Alpha', 'Alpha copy'));
  const app = await phone.startWithSongs('Bravo');
  expect(app.shows('2 songs added, 1 duplicate set aside.')).toBe(true);
  expect(app.songs()).toEqual(['Alpha', 'Bravo']);

  await app.openTab('Add music');
  await app.tap('Hidden and removed songs');
  await app.tap('List too');
  await app.goBack();
  await app.openTab('Songs');
  expect(app.songs()).toEqual(['Alpha', 'Alpha', 'Bravo']);
});

describe('scanning the device', () => {
  test('explains itself when access is refused, and again when Android stops asking', async () => {
    phone.permission.answer = 'denied';
    const app = await phone.startApp();
    await app.openTab('Add music');
    await app.tap(/^Scan this device/);
    expect(app.shows('Access to audio files was not allowed')).toBe(true);
    expect(app.hasButton('Open settings')).toBe(false);

    phone.permission.answer = 'blocked';
    await app.tap(/^Scan this device/);
    expect(app.hasButton('Open settings')).toBe(true);
  });

  test('does not list songs again that a folder brought in already', async () => {
    const app = await phone.startWithSongs('Alpha', 'Bravo');
    await app.openTab('Add music');
    await app.tap(/^Scan this device/);
    await app.waitFor(() => app.button('Remove This device'));
    await app.openTab('Songs');
    expect(app.songs()).toEqual(['Alpha', 'Bravo']);
  });
});

test('removing a folder asks first and leaves the files alone', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.openTab('Add music');
  await app.tap('Remove Music');
  expect(phone.dialog?.message).toBe(
    '2 songs will leave the library, also in playlists. No file is deleted.'
  );
  await app.answer('Remove');
  await app.openTab('Songs');
  expect(app.shows('No songs yet')).toBe(true);
  expect(fs.readdirSync(phone.disk.folder('Music'))).toHaveLength(2);
});

test('an unknown address opened by another app leads to the songs', async () => {
  const app = await phone.startApp('/some/where?else=1');
  expect(app.shows('No songs yet')).toBe(true);
});

test('a library that cannot be opened is reported, and another try can work', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  phone.isDatabaseDamaged = true;
  const app = await phone.startApp();
  expect(app.shows('Your library could not be opened')).toBe(true);
  expect(app.shows('file is not a database')).toBe(true);
  phone.isDatabaseDamaged = false;
  await app.tap('Try again');
  expect(app.shows('No songs yet')).toBe(true);
  jest.restoreAllMocks();
});
