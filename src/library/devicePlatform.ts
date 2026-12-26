import { Directory, File, FileMode } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';

import type { FoundFile, SongFile } from '@/db/tracks';

import { deleteUnusedCovers, discard, resolveUri, saveCover, takeSong } from './appStorage';
import type { AudioFile } from './audioFile';
import { isAudioFile, mayBeFolder } from './audioFormats';
import { locateDocument } from './fileKey';
import type { LibraryPlatform } from './LibraryController';
import {
  deleteDeviceAudio,
  getAudioPermission,
  isDeviceAudio,
  listDeviceAudio,
} from './mediaLibrary';

const PARALLEL_LISTINGS = 4;

/** Walks a folder that was picked on Android. */
async function listFolder(root: string, report: (files: FoundFile[]) => void, signal: AbortSignal) {
  const visited = new Set([root]);
  let level = [root];

  const list = async (folder: string) => {
    try {
      return await StorageAccessFramework.readDirectoryAsync(folder);
    } catch {
      if (folder === root) {
        throw new Error('The app can no longer open this folder. Add it again to restore access.');
      }
      // Android tells names but not types, so this was a file that looked like a folder.
      return [];
    }
  };

  while (level.length > 0) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += PARALLEL_LISTINGS) {
      if (signal.aborted) return;
      const listings = await Promise.all(level.slice(i, i + PARALLEL_LISTINGS).map(list));
      const files: FoundFile[] = [];
      for (const uri of listings.flat()) {
        const location = locateDocument(uri);
        if (isAudioFile(location.name)) {
          files.push({ ...location, uri });
        } else if (mayBeFolder(location.name) && !visited.has(uri)) {
          visited.add(uri);
          next.push(uri);
        }
      }
      report(files);
    }
    level = next;
  }
}

export function openFile(uri: string): AudioFile {
  const handle = new File(resolveUri(uri)).open(FileMode.ReadOnly);
  const { size } = handle;
  if (!size) {
    handle.close();
    throw new Error('The file is empty.');
  }
  return {
    size,
    read: async (position, length) => {
      handle.offset = position;
      return handle.readBytes(length);
    },
    close: () => handle.close(),
  };
}

/** Far more than anybody sings. */
const LARGEST_LYRICS = 1_000_000;

async function readLyricsFile({ uri, key }: SongFile): Promise<Uint8Array | null> {
  // The media library numbers its files, so there the neighbour is found by the path.
  const song = isDeviceAudio(uri)
    ? `file://${key.split('/').map(encodeURIComponent).join('/')}`
    : resolveUri(uri);
  const extension = /\.\w+$/;
  if (!extension.test(song)) return null;
  const file = new File(song.replace(extension, '.lrc'));
  return file.exists && file.size <= LARGEST_LYRICS ? file.bytes() : null;
}

/** Deletes files outside the media library one by one, and the others with a single question. */
async function deleteFiles(uris: string[]): Promise<boolean[]> {
  const inMediaLibrary = uris.filter(isDeviceAudio);
  const mediaLibraryDone =
    inMediaLibrary.length > 0 && (await deleteDeviceAudio(inMediaLibrary).catch(() => false));
  return uris.map((uri) => {
    if (isDeviceAudio(uri)) return mediaLibraryDone;
    try {
      const file = new File(resolveUri(uri));
      if (file.exists) file.delete();
      return true;
    } catch {
      return false;
    }
  });
}

export const devicePlatform: LibraryPlatform = {
  async listFiles(source, report, signal) {
    if (source.kind === 'folder') return listFolder(source.uri, report, signal);
    if (source.kind === 'device') {
      if ((await getAudioPermission()) !== 'granted') {
        throw new Error('The app may not read audio files. Allow it in the system settings.');
      }
      return listDeviceAudio(report, signal);
    }
  },
  openFile,
  readLyricsFile,
  takeFile: takeSong,
  discardFile: discard,
  saveCover,
  deleteFiles,
  deleteUnusedCovers,
};

const AUDIO_TYPES = ['audio/*', 'application/ogg'];

/** Lets the user pick songs. Returns their addresses, or none if the user backed out. */
export async function pickSongs(): Promise<string[]> {
  const picked = await File.pickFileAsync({ multipleFiles: true, mimeTypes: AUDIO_TYPES });
  return picked.canceled ? [] : picked.result.map((file) => file.uri);
}

/** Lets the user pick an image. Returns null if the user backed out. */
export async function pickImage(): Promise<File | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['image/*'] });
  return picked.canceled ? null : picked.result;
}

/** Lets the user pick a folder. Returns null if the user backed out. */
export async function pickFolder(): Promise<Directory | null> {
  try {
    return await Directory.pickDirectoryAsync();
  } catch {
    return null;
  }
}

/** All songs in a folder, for iOS, where access to a picked folder ends when the app closes. */
export function songsInFolder(folder: Directory): string[] {
  return folder.list().flatMap((entry) => {
    if (entry instanceof Directory) return entry.name.startsWith('.') ? [] : songsInFolder(entry);
    return isAudioFile(entry.name) ? [entry.uri] : [];
  });
}
