import fs from 'node:fs';

import { Phone } from './phone';

let phone: Phone;
beforeEach(() => {
  phone = new Phone();
});
afterEach(() => phone.cleanUp());

/** iOS is not the first target. This makes sure that it still gets a working app. */
test('songs are copied into the app and play from there', async () => {
  for (const title of ['Alpha', 'Bravo', 'Charlie']) phone.addSong(title);
  const app = await phone.startApp();
  await app.openTab('Add music');
  // iOS lets no app look through the music of the device.
  expect(app.hasButton(/^Scan this device/)).toBe(false);
  await app.tap(/^Choose a folder/);
  await app.waitFor(() => app.text('3 songs added.'));

  // iOS ends the access to a folder together with the app.
  fs.rmSync(phone.disk.folder('Music'), { recursive: true });
  await app.openTab('Songs');
  await app.tap(/^Bravo/);
  await app.listen(10);
  expect(phone.audio.sound).toEqual([
    { uri: expect.stringContaining('/songs/'), from: 0, to: 10 },
  ]);
  await app.tap(/^Open player/);
  await app.tap('Next song');
  expect(app.shows('Charlie')).toBe(true);
  await app.kill();

  const again = await phone.startApp();
  expect(again.songs()).toEqual(['Alpha', 'Bravo', 'Charlie']);
  await again.tap('Open player. Charlie, The Testers');
  await again.tap('Play');
  await again.tap('Previous song');
  expect(again.shows('Bravo')).toBe(true);
  expect(phone.audio.active?.isPlaying).toBe(true);
});
