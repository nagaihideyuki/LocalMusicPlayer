import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { coverName } from './audioFile';
import { extensionOf } from './fileName';

/**
 * Files the app owns. The database stores their path inside the app's folder and not the full
 * address, because iOS moves that folder with every update.
 */

const SONGS = 'songs';
const COVERS = 'covers';

/** Large enough for a full-screen cover. The system decodes the lock screen image at full size. */
const COVER_SIZE = 800;
/** Covers above this are worth the time it takes to shrink them. */
const LARGE_COVER = 200_000;

const root = Paths.document.uri.replace(/\/*$/, '/');

/** Full address of a stored path. Addresses of files outside the app pass through. */
export function resolveUri(pathOrUri: string): string {
  return /^[a-z]+:/i.test(pathOrUri) ? pathOrUri : root + pathOrUri;
}

function folder(name: string): Directory {
  const directory = new Directory(Paths.document, name);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

/**
 * Copies a picked song into the app.
 *
 * The address of a picked file on Android can be just a number. Its real name shows only on a copy
 * made into a folder, hence the detour.
 */
export async function takeSong(uri: string): Promise<{ path: string; fileName: string }> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const inbox = new Directory(Paths.cache, `import-${id}`);
  inbox.create({ intermediates: true });
  try {
    await new File(uri).copy(inbox);
    const copy = inbox.list().find((entry) => entry instanceof File);
    if (!copy) throw new Error('The file could not be copied.');
    const fileName = copy.name;
    // The id serves as the name, so that a # or % in a title can never break an address.
    const path = `${SONGS}/${id}.${extensionOf(fileName)}`;
    folder(SONGS);
    await copy.move(new File(Paths.document, path));
    return { path, fileName };
  } finally {
    if (inbox.exists) inbox.delete();
  }
}

/** Deletes a file the app owns. */
export function discard(path: string) {
  const file = new File(resolveUri(path));
  if (file.exists) file.delete();
}

const saving = new Map<string, Promise<string>>();

/** Stores a cover once, however many songs carry it, and returns its path. */
export function saveCover(image: Uint8Array): Promise<string> {
  const name = coverName(image);
  let task = saving.get(name);
  if (!task) {
    task = writeCover(name, image).finally(() => saving.delete(name));
    saving.set(name, task);
  }
  return task;
}

async function writeCover(name: string, image: Uint8Array): Promise<string> {
  const path = `${COVERS}/${name}`;
  const target = new File(folder(COVERS), name);
  if (target.exists) return path;

  // Written elsewhere first, so that an interrupted import leaves no half cover behind.
  const draft = new File(Paths.cache, name);
  try {
    await draft.write(image);
    const uri = image.length > LARGE_COVER ? await shrink(draft.uri) : draft.uri;
    await new File(uri).move(target);
    return path;
  } finally {
    if (draft.exists) draft.delete();
  }
}

async function shrink(uri: string): Promise<string> {
  const bounds = { maxWidth: COVER_SIZE, maxHeight: COVER_SIZE };
  const rendered = await ImageManipulator.manipulate(uri, bounds).renderAsync();
  return (await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 })).uri;
}

/** Deletes covers that no song uses any more. */
export function deleteUnusedCovers(inUse: readonly string[]) {
  const keep = new Set(inUse);
  for (const file of folder(COVERS).list()) {
    if (file instanceof File && !keep.has(`${COVERS}/${file.name}`)) file.delete();
  }
}
