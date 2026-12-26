import { Phone, type App } from './phone';

let phone: Phone;
beforeEach(() => {
  phone = new Phone();
});
afterEach(() => phone.cleanUp());

/** Makes a playlist with some of the songs and leaves it open. */
async function createPlaylist(app: App, name: string, ...songs: string[]) {
  await app.openTab('Playlists');
  await app.tap('New playlist');
  await app.type('Name', name);
  await app.tap('Create');
  if (songs.length === 0) return;
  await app.tap('Add songs');
  for (const song of songs) await app.press(app.checkbox(new RegExp(`^${song}`)));
  await app.tap(/^Add \d+ songs?$/);
}

test('a playlist is made, filled, played and kept apart from the library', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await createPlaylist(app, 'Bus rides', 'Charlie', 'Alpha');
  expect(app.songs()).toEqual(['Charlie', 'Alpha']);

  await app.tap(/^Charlie/);
  await app.tap(/^Open player/);
  expect(app.shows('Bus rides')).toBe(true);
  await app.tap('Up next');
  expect(app.movableSongs()).toEqual(['Alpha']);
  await app.goBack();
  await app.goBack();

  // Songs that are already in it are not offered again.
  await app.tap('Add songs');
  expect(() => app.checkbox(/^Alpha/)).toThrow('Not on the screen');
  expect(app.checkbox(/^Bravo/)).toBeTruthy();
  await app.goBack();

  await app.openTab('Songs');
  expect(app.songs()).toEqual(['Alpha', 'Bravo', 'Charlie']);
});

test('songs are added from their menu, one or several at a time', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie');
  await app.tap('More options for Alpha');
  await app.tap('Add to playlist');
  await app.tap('New playlist');
  await app.type('Name', 'Mix');
  await app.tap('Create');
  expect(app.shows('1 song added to Mix.')).toBe(true);

  await app.hold(/^Alpha/);
  await app.press(app.checkbox(/^Charlie/));
  await app.tap('Playlist');
  await app.tap(/^Mix/);
  expect(app.shows('1 song added, the rest was already in Mix.')).toBe(true);
  await app.openTab('Playlists');
  await app.tap(/^Mix/);
  expect(app.songs()).toEqual(['Alpha', 'Charlie']);
});

test('songs are moved and removed, and it is all still there after a restart', async () => {
  const before = await phone.startWithSongs('Alpha', 'Bravo', 'Charlie', 'Delta');
  await createPlaylist(before, 'Mix', 'Alpha', 'Bravo', 'Charlie', 'Delta');
  await before.tap('Playlist options');
  await before.tap('Reorder and remove songs');
  await before.tap('Move Alpha');
  await before.tap('Move to the bottom');
  await before.tap('Move Charlie');
  await before.tap('Move up');
  expect(before.movableSongs()).toEqual(['Charlie', 'Bravo', 'Delta', 'Alpha']);
  await before.tap('Remove Bravo');
  await before.tap('Remove Delta');
  expect(before.movableSongs()).toEqual(['Charlie', 'Alpha']);
  await before.tap('Undo');
  expect(before.movableSongs()).toEqual(['Charlie', 'Delta', 'Alpha']);
  await before.tap('Done');
  await before.kill();

  const app = await phone.startApp();
  expect(app.songs()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
  await app.openTab('Playlists');
  await app.tap('Mix, 3 songs');
  expect(app.songs()).toEqual(['Charlie', 'Delta', 'Alpha']);
});

test('a hidden song stays in its playlists, a removed one does not', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await createPlaylist(app, 'Mix', 'Alpha', 'Bravo');
  await app.tap('More options for Alpha');
  await app.tap('Hide from Songs');
  expect(app.songs()).toEqual(['Alpha', 'Bravo']);

  await app.tap('More options for Alpha');
  await app.tap('Remove from library');
  expect(app.songs()).toEqual(['Bravo']);
  await app.tap('Undo');
  expect(app.songs()).toEqual(['Alpha', 'Bravo']);
  await app.openTab('Songs');
  expect(app.songs()).toEqual(['Bravo']);
});

test('a playlist is renamed, and deleted only after a question', async () => {
  const app = await phone.startWithSongs('Alpha');
  await createPlaylist(app, 'Mix', 'Alpha');
  await app.tap('Playlist options');
  await app.tap('Rename');
  await app.type('Name', '  Evening mix ');
  await app.tap('Rename');
  expect(app.shows('Evening mix')).toBe(true);

  await app.tap('Playlist options');
  await app.tap('Delete playlist');
  expect(phone.dialog).toMatchObject({
    title: 'Delete “Evening mix”?',
    message: 'The songs in it stay in your library.',
  });
  await app.answer('Cancel');
  expect(app.shows('Evening mix')).toBe(true);
  await app.tap('Playlist options');
  await app.tap('Delete playlist');
  await app.answer('Delete');
  expect(app.shows('No playlists of your own')).toBe(true);
  await app.openTab('Songs');
  expect(app.songs()).toEqual(['Alpha']);
});

test('"Liked Songs" is there from the start and cannot be renamed or deleted', async () => {
  const app = await phone.startWithSongs('Alpha', 'Bravo');
  await app.tap(/^Bravo/);
  await app.tap(/^Open player/);
  await app.tap('Like');
  expect(app.button('Like').props.accessibilityState).toMatchObject({ selected: true });
  await app.tap('Close player');

  await app.openTab('Playlists');
  await app.tap('Liked Songs, 1 song');
  expect(app.songs()).toEqual(['Bravo']);
  await app.tap('Playlist options');
  expect(app.hasButton('Reorder and remove songs')).toBe(true);
  expect(app.hasButton('Rename')).toBe(false);
  expect(app.hasButton('Delete playlist')).toBe(false);
});
