import type { FoundFile } from '@/db/tracks';

/**
 * iOS keeps other apps out of the device's music, so there is nothing to scan. The Android version
 * of this module is in `mediaLibrary.android.ts`.
 */
export type AudioPermission = 'granted' | 'denied' | 'blocked' | 'undetermined';

export const canScanDevice = false;

export async function getAudioPermission(): Promise<AudioPermission> {
  return 'blocked';
}

export async function requestAudioPermission(): Promise<AudioPermission> {
  return 'blocked';
}

export async function listDeviceAudio(
  _report: (files: FoundFile[]) => void,
  _signal: AbortSignal
): Promise<void> {
  throw new Error('Device scans are only available on Android.');
}

export function isDeviceAudio(_uri: string): boolean {
  return false;
}

export async function deleteDeviceAudio(_uris: string[]): Promise<boolean> {
  return false;
}
