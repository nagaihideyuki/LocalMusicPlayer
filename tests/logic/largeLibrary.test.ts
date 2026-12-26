import { loadPlaylists } from '@/db/playlists';
import { addSource } from '@/db/sources';
import { loadTracks } from '@/db/tracks';
import { Importer } from '@/library/importer';

import { openTestDatabase } from '../support/nodeDatabase';
import { SyntheticPlatform } from '../support/syntheticMp3';

const COUNT = 5000;
const never = new AbortController().signal;

test(`${COUNT} songs, then many new, copied, deleted and moved ones at once`, async () => {
  const db = openTestDatabase();
  const device = new SyntheticPlatform(COUNT);
  let updates = 0;
  const importer = new Importer(db, device, { onTracksChanged: () => updates++ });
  const source = addSource(db, { kind: 'folder', uri: 'memory:', name: 'Music' });
  const visible = () => loadTracks(db).filter((track) => track.duplicateOf === null && track.uri);

  let started = Date.now();
  expect(await importer.scan([source], never)).toMatchObject({
    added: COUNT,
    duplicates: 0,
    unreadable: 0,
    failures: [],
  });
  const importTime = Date.now() - started;
  expect(visible()).toHaveLength(COUNT);
  expect(visible().every((track) => track.title.startsWith('Song ') && track.album)).toBe(true);
  // The interface must not be redrawn for every single song.
  expect(updates).toBeLessThan(5 + importTime / 300);

  started = Date.now();
  expect(await importer.scan([source], never)).toMatchObject({ added: 0, missing: 0 });
  const rescanTime = Date.now() - started;

  // 1,000 new songs, 300 copies of known ones, 200 deleted and 100 renamed.
  const next = COUNT;
  for (let i = 0; i < 1000; i++) device.files.set(next + i, next + i);
  for (let i = 0; i < 300; i++) device.files.set(next + 1000 + i, i);
  for (let i = 1000; i < 1200; i++) device.files.delete(i);
  for (let i = 2000; i < 2100; i++) {
    device.files.delete(i);
    device.files.set(next + 1300 + i, i);
  }
  expect(await importer.scan([source], never)).toMatchObject({
    added: 1000,
    duplicates: 300,
    missing: 200,
    moved: 100,
    unreadable: 0,
  });
  expect(visible()).toHaveLength(COUNT + 1000 - 200);
  expect(new Set(visible().map((track) => track.title)).size).toBe(COUNT + 1000 - 200);
  expect(loadPlaylists(db)).toHaveLength(1);

  console.info(`Imported ${COUNT} songs in ${importTime} ms, scanned them again in ${rescanTime} ms.`);
  db.close();
}, 60_000);
