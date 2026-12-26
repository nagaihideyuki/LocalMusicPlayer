import fs from 'node:fs';

import { Phone, type App } from './phone';

let phone: Phone;
beforeEach(() => {
  phone = new Phone();
});
afterEach(() => phone.cleanUp());

const heard = () => (phone.audio.active?.isPlaying ? phone.audio.active.currentUri : null);
const playerAt = () => phone.audio.active?.currentStatus.currentTime;

/** One line every four seconds, beginning at 0:04. */
const lrc = (name: string, lines = 14) =>
  Array.from({ length: lines }, (_, i) => {
    const time = (i + 1) * 4;
    return `[00:${String(time % 60).padStart(2, '0')}.00]${name} at ${time}`;
  }).join('\n');

const addSong = (title: string, lyrics?: string) => phone.addSong(title, 'The Testers', 'Test Album', lyrics);

/** Plays the song and opens its lyrics. */
async function openLyrics(title: string, app?: App) {
  const started = app ?? (await phone.startWithSongs());
  await started.tap(new RegExp(`^${title}`));
  await started.tap(/^Open player/);
  await started.tap('Lyrics');
  await started.settle();
  return started;
}

/** Where the list has to be for a line to be in the middle. Lines are 100 high and the screen 900. */
const middleOf = (line: number) => line * 100 - 400;

test('lines light up with the music, and the list keeps the current one in the middle', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  expect(app.currentLine()).toBeNull();
  await app.listen(3.5);
  expect(app.currentLine()).toBeNull();
  await app.listen(0.5);
  expect(app.currentLine()).toBe('Alpha at 4');
  await app.listen(3.5);
  expect(app.currentLine()).toBe('Alpha at 4');
  await app.listen(30);
  expect(app.currentLine()).toBe('Alpha at 36');
  expect(app.scrolledTo()).toBe(middleOf(8));
  await app.listen(20);
  expect(app.currentLine()).toBe('Alpha at 56');
  // The end of the list: 14 lines and the room below them.
  expect(app.scrolledTo()).toBe(15 * 100 - 900);
});

test('a new line that is in view takes the list one movement', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  const before = app.movements().length;
  for (let line = 0; line < 4; line++) await app.listen(4);
  expect(app.movements().slice(before)).toEqual([0, 1, 2, 3].map(middleOf));
});

test('the seek bar under the lyrics rests, and is right again when it comes back', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  await app.listen(10);
  expect(app.seekBars()).toEqual(['0:00 of 1:00', '0:10 of 1:00']);
  await app.tap('Close');
  expect(app.seekBars()).toEqual(['0:10 of 1:00']);
  await app.listen(5);
  expect(app.seekBars()).toEqual(['0:15 of 1:00']);
});

test('a line lights up on time, even between two reports of the player', async () => {
  addSong('Alpha', '[00:01.00]One\n[00:01.20]Two\n[00:01.40]Three\n[00:09.00]Four');
  const app = await openLyrics('Alpha');
  await app.listen(1);
  expect(app.currentLine()).toBe('One');
  await app.wait(140);
  expect(app.currentLine()).toBe('One');
  await app.wait(20);
  expect(app.currentLine()).toBe('Two');
  // The player reports a position a little behind the timer. The line stays.
  await app.listen(0.15);
  expect(app.currentLine()).toBe('Two');
  await app.listen(0.35);
  expect(app.currentLine()).toBe('Three');
  await app.tap('Pause');
  await app.wait(60_000);
  expect(app.currentLine()).toBe('Three');
});

test('a tap on a line jumps to it and goes on playing', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  await app.listen(5);
  await app.tap('Alpha at 24');
  expect(app.currentLine()).toBe('Alpha at 24');
  expect(playerAt()).toBe(24);
  expect(app.scrolledTo()).toBe(middleOf(5));
  await app.listen(5);
  expect(heard()).toContain('Alpha');
  expect(playerAt()).toBe(29);
  expect(app.currentLine()).toBe('Alpha at 28');

  await app.tap('Alpha at 8');
  expect(app.currentLine()).toBe('Alpha at 8');
  expect(playerAt()).toBe(8);
});

test('a tap on a line while paused moves the position and stays paused', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  await app.listen(5);
  await app.tap('Pause');
  await app.tap('Alpha at 12');
  expect(app.currentLine()).toBe('Alpha at 12');
  expect(app.shows('0:12')).toBe(true);
  await app.listen(10);
  expect(heard()).toBeNull();
  expect(app.currentLine()).toBe('Alpha at 12');
  await app.tap('Play');
  await app.listen(1);
  expect(playerAt()).toBe(13);
});

test('the lyrics follow the seek bar', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  for (const [target, line] of [[41, 'Alpha at 40'], [9.5, 'Alpha at 8'], [2, null], [59, 'Alpha at 56']] as const) {
    await app.slideTo(target);
    expect(app.currentLine()).toBe(line);
  }
});

test('songs can be switched, also faster than their lyrics are read', async () => {
  const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
  for (const title of titles) addSong(title, lrc(title));
  const app = await openLyrics('Alpha');
  await app.tap('Next song');
  await app.waitFor(() => app.text('Bravo at 4'));
  expect(app.shows('Alpha at 4')).toBe(false);

  await app.tapFast('Next song', 4);
  await app.tapFast('Previous song', 1);
  await app.settle();
  await app.waitFor(() => app.text('Echo at 4'));
  await app.listen(9);
  expect(heard()).toContain('Echo');
  expect(app.currentLine()).toBe('Echo at 8');
  for (const title of titles) expect(app.shows(`${title} at 4`)).toBe(title === 'Echo');

  // The next song starts by itself, and its lyrics come with it.
  await app.listen(56);
  await app.waitFor(() => app.text('Foxtrot at 4'));
  expect(app.currentLine()).toBe('Foxtrot at 4');
});

test('a finger stops the list, which returns to the music after a while or at the press of a button', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  await app.listen(20);
  expect(app.scrolledTo()).toBe(middleOf(4));

  await app.drag('scrollBeginDrag');
  await app.listen(4);
  await app.wait(30_000);
  expect(app.scrolledTo()).toBe(middleOf(4));
  await app.drag('scrollEndDrag');
  await app.wait(4900);
  expect(app.scrolledTo()).toBe(middleOf(4));
  expect(app.hasButton('Back to current line')).toBe(true);
  await app.wait(200);
  expect(app.currentLine()).toBe('Alpha at 28');
  expect(app.scrolledTo()).toBe(middleOf(6));
  expect(app.hasButton('Back to current line')).toBe(false);

  await app.drag('scrollBeginDrag');
  await app.drag('scrollEndDrag');
  await app.listen(8);
  expect(app.scrolledTo()).toBe(middleOf(6));
  await app.tap('Back to current line');
  expect(app.scrolledTo()).toBe(middleOf(7));
  expect(app.hasButton('Back to current line')).toBe(false);

  // A tap on a line ends the pause as well.
  await app.drag('scrollBeginDrag');
  await app.tap('Alpha at 24');
  expect(app.scrolledTo()).toBe(middleOf(5));
  expect(app.hasButton('Back to current line')).toBe(false);
});

test('while the music is paused, the list stays where the finger has left it', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  await app.listen(20);
  await app.drag('scrollBeginDrag');
  await app.drag('scrollEndDrag');
  await app.tap('Pause');
  await app.wait(60_000);
  expect(app.hasButton('Back to current line')).toBe(true);
  expect(app.scrolledTo()).toBe(middleOf(4));
  await app.tap('Play');
  await app.wait(5100);
  expect(app.hasButton('Back to current line')).toBe(false);
  expect(app.scrolledTo()).toBe(middleOf(5));
});

test('lyrics without times can be read but not tapped', async () => {
  addSong('Alpha', 'Only words\n\n[Chorus]\nand no times');
  const app = await openLyrics('Alpha');
  await app.listen(30);
  expect(app.shows('Only words')).toBe(true);
  expect(app.shows('[Chorus]')).toBe(true);
  expect(app.shows('and no times')).toBe(true);
  expect(app.hasButton('Only words')).toBe(false);
  expect(app.currentLine()).toBeNull();
});

test('a song without lyrics says so and plays on', async () => {
  addSong('Alpha');
  const app = await openLyrics('Alpha');
  expect(app.shows('No lyrics available')).toBe(true);
  await app.listen(3);
  expect(heard()).toContain('Alpha');
  // One can be added while the app is running.
  fs.writeFileSync(`${phone.disk.folder('Music')}/Alpha.lrc`, lrc('File'));
  await app.goBack();
  await app.tap('Lyrics');
  await app.waitFor(() => app.text('File at 4'));
  await app.listen(5);
  expect(app.currentLine()).toBe('File at 8');
});

test('lyrics in SYLT frames, as written by another program', async () => {
  const file = phone.disk.put('../fixtures-lyrics/sylt.mp3', 'Music/Blue Hour.mp3');
  phone.audio.files.set(file, { duration: 60 });
  const app = await openLyrics('Blue Hour');
  await app.listen(3);
  expect(app.currentLine()).toBe('Second line');
  await app.tap('Third line');
  expect(playerAt()).toBe(4.75);
});

test('a music file is read once, however often its lyrics are opened', async () => {
  addSong('Alpha', lrc('Alpha'));
  const app = await openLyrics('Alpha');
  const open = jest.spyOn(phone.disk, 'openFile');
  for (let i = 0; i < 3; i++) {
    await app.goBack();
    await app.tap('Close player');
    await app.tap(/^Open player/);
    await app.tap('Lyrics');
    expect(app.shows('Alpha at 4')).toBe(true);
  }
  expect(open).not.toHaveBeenCalled();
});

test('after some time in the background, the lyrics are where the music is', async () => {
  for (const title of ['Alpha', 'Bravo']) addSong(title, lrc(title));
  const app = await openLyrics('Alpha');
  await app.leaveFor(29);
  expect(app.currentLine()).toBe('Alpha at 28');
  expect(app.scrolledTo()).toBe(middleOf(6));

  await app.leaveFor(45);
  await app.waitFor(() => app.text('Bravo at 4'));
  expect(app.currentLine()).toBe('Bravo at 12');
});

test('after a restart, the lyrics open at the line where the song was left', async () => {
  addSong('Alpha', lrc('Alpha'));
  const before = await openLyrics('Alpha');
  await before.listen(41);
  await before.tap('Pause');
  await before.kill();

  const app = await phone.startApp();
  await app.tap(/^Open player/);
  await app.tap('Lyrics');
  await app.waitFor(() => app.text('Alpha at 40'));
  expect(app.currentLine()).toBe('Alpha at 40');
  await app.tap('Alpha at 32');
  expect(app.currentLine()).toBe('Alpha at 32');
  await app.tap('Play');
  await app.listen(1);
  expect(playerAt()).toBe(33);
});

test('a file that has gone has no lyrics, and nothing else breaks', async () => {
  const file = addSong('Alpha', lrc('Alpha'));
  addSong('Bravo', lrc('Bravo'));
  const started = await phone.startWithSongs();
  fs.rmSync(file);
  const app = await openLyrics('Alpha', started);
  expect(app.shows('No lyrics available')).toBe(true);
  await app.tap('Next song');
  await app.waitFor(() => app.text('Bravo at 4'));
});
