import { create } from 'zustand';

import { EMPTY_QUEUE, type QueueState } from '@/audio/queue';

export type PlayerState = {
  queue: QueueState;
  /** What the play button shows. */
  playing: boolean;
  /** Seconds into the current song. */
  position: number;
  /** Length of the current song in seconds, 0 while unknown. */
  duration: number;
};

export const STOPPED: PlayerState = { queue: EMPTY_QUEUE, playing: false, position: 0, duration: 0 };

/** What the mini player and the full player show. Only the `PlayerController` writes to it. */
export const usePlayer = create<PlayerState>(() => STOPPED);
