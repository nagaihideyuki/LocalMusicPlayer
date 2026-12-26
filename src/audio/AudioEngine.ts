/** One song as the player needs it. */
export type EngineItem = {
  /** The slot in the queue. One song can sit in several slots. */
  key: number;
  uri: string;
  title: string;
  artist: string | null;
  album: string | null;
  artworkUri: string | null;
};

export type EngineEvent =
  /** The player went to a neighbouring song, now at `key`: the last one ended, or someone pressed a
   * button on the lock screen or a headset. Answer with `show`, so that the neighbours are right
   * again. */
  | { type: 'moved'; by: number; key: number }
  | { type: 'status'; playing: boolean; position: number; duration: number | null }
  /** The last song has ended and nothing follows. Answer with `pause`, or the player starts by itself
   * as soon as it gets another song. */
  | { type: 'finished' }
  /** The current song cannot be played. */
  | { type: 'failed'; message: string };

/**
 * The player underneath the app.
 *
 * It knows the current song and a few neighbours, never the whole queue. That is enough to go on by
 * itself while the app is asleep, and it keeps a queue of thousands of songs out of native memory.
 */
export interface AudioEngine {
  onEvent: (event: EngineEvent) => void;
  /** How many neighbours to pass to `show`. */
  readonly reach: { before: number; after: number };

  /**
   * Sets the current song and its neighbours. A song that is already playing goes on undisturbed,
   * unless `start` asks for it to begin at a position.
   */
  show(items: readonly EngineItem[], index: number, start?: { position: number }): void;
  play(): void;
  pause(): void;
  seekTo(seconds: number): void;
  /** Repeats the current song until told otherwise. */
  setLoopCurrent(loop: boolean): void;
  /** Reports at once what has happened since the last event. */
  catchUp(): void;
  /** Stops and takes the controls off the lock screen. */
  unload(): void;
}
