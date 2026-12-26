import { Alert } from 'react-native';

import type { Playlist } from '@/db/playlists';
import type { TrackStatus } from '@/db/tracks';
import type { ImportSummary } from '@/library/importer';
import { library, player } from '@/services';
import { showToast } from '@/stores/toastStore';
import { describeError, plural } from '@/utils/format';

/** What menus and selections offer for one or several songs, with a word on what happened. */

type Ids = readonly number[];

const songs = (ids: Ids) =>
  ids.length === 1 ? `“${library.getTrack(ids[0]!)?.title}”` : plural(ids.length, 'song');

export function playNext(ids: Ids) {
  player.playNext(ids);
  showToast(ids.length === 1 ? `${songs(ids)} plays next.` : `${songs(ids)} play next.`);
}

export function addToQueue(ids: Ids) {
  player.addToQueue(ids);
  showToast(`${songs(ids)} added to the queue.`);
}

/** Changes the status and offers to undo it. */
function setStatus(ids: Ids, status: TrackStatus, message: string) {
  const before = new Map<TrackStatus, number[]>();
  for (const id of ids) {
    const old = library.getTrack(id)?.status;
    if (old && old !== status) before.set(old, [...(before.get(old) ?? []), id]);
  }
  library.setStatus(ids, status);
  showToast(message, {
    label: 'Undo',
    onPress: () => {
      for (const [old, changed] of before) library.setStatus(changed, old);
    },
  });
}

export function hide(ids: Ids) {
  setStatus(ids, 'hidden', `${songs(ids)} hidden from Songs. Playlists keep ${ids.length === 1 ? 'it' : 'them'}.`);
}

export function removeFromLibrary(ids: Ids) {
  setStatus(ids, 'removed', `${songs(ids)} removed from the library. No file was deleted.`);
}

export function restore(ids: Ids) {
  library.setStatus(ids, 'active');
  showToast(`${songs(ids)} back in the library.`);
}

export function removeFromPlaylist(playlist: Playlist, ids: Ids) {
  const before = playlist.trackIds;
  const message = `${songs(ids)} removed from ${playlist.name}.`;
  library.removeFromPlaylist(playlist.id, ids);
  showToast(message, {
    label: 'Undo',
    onPress: () => library.setPlaylistTracks(playlist.id, before),
  });
}

export function addToPlaylist(playlist: Playlist, ids: Ids) {
  const added = library.addToPlaylist(playlist.id, ids);
  if (added === ids.length) showToast(`${songs(ids)} added to ${playlist.name}.`);
  else if (added > 0) showToast(`${plural(added, 'song')} added, the rest was already in ${playlist.name}.`);
  else showToast(`Already in ${playlist.name}.`);
}

/** Deletes the actual files, but only after a dialog that says exactly that. */
export function deleteFiles(ids: Ids, onDeleted?: () => void) {
  const [first] = ids;
  const what =
    ids.length === 1
      ? `“${library.getTrack(first!)?.fileName}” will be deleted from this device.`
      : `${plural(ids.length, 'file')} will be deleted from this device.`;
  const remove = async () => {
    const { deleted, stillHaveCopies, failed } = await library.deleteFiles(ids);
    if (deleted > 0) onDeleted?.();
    const parts = [
      deleted > 0 && `${plural(deleted, 'file')} deleted.`,
      stillHaveCopies > 0 && `${plural(stillHaveCopies, 'song')} stayed, because another copy exists.`,
      failed > 0 && `${plural(failed, 'file')} could not be deleted.`,
    ];
    showToast(parts.filter(Boolean).join(' '));
  };
  Alert.alert(ids.length === 1 ? 'Delete the file?' : 'Delete the files?', `${what} This cannot be undone.`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: () => remove().catch(() => showToast('The files could not be deleted.')),
    },
  ]);
}

export function describeImport(summary: ImportSummary): string {
  const { added, moved, duplicates, missing, unreadable, cancelled } = summary;
  const parts = [
    added > 0 && `${plural(added, 'song')} added`,
    moved > 0 && `${moved} moved or renamed`,
    duplicates > 0 && `${plural(duplicates, 'duplicate')} set aside`,
    missing > 0 && `${missing} missing`,
    unreadable > 0 && `${unreadable} with unreadable tags`,
  ].filter(Boolean);
  const result = parts.length > 0 ? parts.join(', ') : 'Nothing new';
  return cancelled ? `Stopped. ${result}.` : `${result}.`;
}

/** Runs an import and reports how it went. */
export async function runImport(start: () => Promise<ImportSummary | null>) {
  try {
    const summary = await start();
    if (!summary) return showToast('Another import is still running.');
    const [failure] = summary.failures;
    showToast(failure ? `${failure.name}: ${failure.reason}` : describeImport(summary));
  } catch (error) {
    showToast(`The import failed. ${describeError(error)}`);
  }
}

export const rescan = () => runImport(() => library.rescan());
