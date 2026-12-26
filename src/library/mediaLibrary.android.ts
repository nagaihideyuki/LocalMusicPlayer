import {
  deleteAssetsAsync,
  getAssetsAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  type Asset,
  type PermissionResponse,
} from 'expo-media-library/legacy';

import type { FoundFile } from '@/db/tracks';

import { isAudioFile } from './audioFormats';
import { locateFile } from './fileKey';

export type AudioPermission = 'granted' | 'denied' | 'blocked' | 'undetermined';

export const canScanDevice = true;

const PAGE = 500;
const SHORTEST_SONG = 30;
const MEDIA_URI = 'content://media/external/audio/media/';

/** Sounds that Android lists as audio although nobody would call them music. */
const NOT_MUSIC = /\/(?:Android|Alarms|Notifications|Ringtones|Recordings|Call ?Recordings?|Voice ?Recorder)\//i;

function toStatus(permission: PermissionResponse): AudioPermission {
  if (permission.granted) return 'granted';
  if (permission.status === 'undetermined') return 'undetermined';
  // Android stops showing the dialog after two refusals. Only the system settings help then.
  return permission.canAskAgain ? 'denied' : 'blocked';
}

export async function getAudioPermission(): Promise<AudioPermission> {
  return toStatus(await getPermissionsAsync(false, ['audio']));
}

export async function requestAudioPermission(): Promise<AudioPermission> {
  return toStatus(await requestPermissionsAsync(false, ['audio']));
}

function toFoundFile(asset: Asset): FoundFile | null {
  const path = asset.uri.replace(/^file:\/\//, '');
  const { key, name, folder } = locateFile(path);
  const tooShort = asset.duration > 0 && asset.duration < SHORTEST_SONG;
  if (!isAudioFile(name) || tooShort || NOT_MUSIC.test(path)) return null;
  return {
    key,
    name,
    folder,
    // The path in `asset.uri` is not escaped, so a song called "#1 Crush" could not be opened by it.
    uri: MEDIA_URI + asset.id,
    modifiedAt: asset.modificationTime || null,
    duration: asset.duration || null,
  };
}

export async function listDeviceAudio(
  report: (files: FoundFile[]) => void,
  signal: AbortSignal
): Promise<void> {
  let after: string | undefined;
  do {
    // Each page is a new query that skips the rows before it. Sorted by id, so that a song added
    // meanwhile comes last and does not push another one from page to page unseen.
    const page = await getAssetsAsync({ mediaType: 'audio', first: PAGE, after, sortBy: [['default', true]] });
    report(page.assets.map(toFoundFile).filter((file) => file !== null));
    after = page.hasNextPage ? page.endCursor : undefined;
  } while (after && !signal.aborted);
}

export function isDeviceAudio(uri: string): boolean {
  return uri.startsWith(MEDIA_URI);
}

/** Asks Android to delete files. From Android 11 on the system shows its own confirmation. */
export async function deleteDeviceAudio(uris: string[]): Promise<boolean> {
  return deleteAssetsAsync(uris.map((uri) => uri.slice(MEDIA_URI.length)));
}
