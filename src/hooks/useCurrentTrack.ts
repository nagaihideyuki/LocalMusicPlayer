import { currentEntry } from '@/audio/queue';
import type { Track } from '@/db/tracks';
import { useLibrary } from '@/stores/libraryStore';
import { usePlayer } from '@/stores/playerStore';

/** The song in the player, whether it is playing or paused. */
export function useCurrentTrack(): Track | undefined {
  const id = usePlayer((state) => currentEntry(state.queue)?.trackId);
  return useLibrary((state) => (id === undefined ? undefined : state.tracks.get(id)));
}
