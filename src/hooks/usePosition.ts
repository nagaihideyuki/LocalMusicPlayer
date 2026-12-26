import { useIsFocused } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { usePlayer } from '@/stores/playerStore';

const never = () => () => {};

/**
 * Seconds into the current song, for a bar that moves with the music.
 *
 * The player reports them twice a second. A bar on a screen that is covered by another one does not
 * listen, because nobody would see it move. It is right again as soon as its screen comes back.
 */
export function usePosition(): number {
  const isInFront = useIsFocused();
  return useSyncExternalStore(isInFront ? usePlayer.subscribe : never, () => usePlayer.getState().position);
}
