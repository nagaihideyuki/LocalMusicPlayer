import type { Database } from '@/db/database';
import { readSetting, writeSetting } from '@/db/settings';
import type { Track } from '@/db/tracks';
import { STOPPED, usePlayer, type PlayerState } from '@/stores/playerStore';

import type { AudioEngine, EngineEvent, EngineItem } from './AudioEngine';
import * as rules from './queue';
import { currentEntry, EMPTY_QUEUE, type QueueContext, type QueueEntry, type QueueState } from './queue';

/** What the player needs to know about the library. */
export type PlayerLibrary = {
  getTrack(id: number): Track | undefined;
  /** Full address of a song or cover. Those kept inside the app are stored without it. */
  resolveUri(path: string): string;
  recordPlay(id: number): void;
};

const QUEUE = 'player.queue';
const POSITION = 'player.position';

/** From here on "previous" goes back to the start of the song instead of to the one before. */
const RESTART_AFTER = 3;
/** So many broken songs in a row mean that something else is wrong, such as a missing SD card. */
const MAX_FAILURES = 5;
const SAVE_EVERY = 5;

/**
 * Keeps the queue, the audio engine and what the interface shows in line with each other.
 *
 * Commands change the queue first and then tell the engine. When the engine moves on by itself, the
 * queue follows.
 */
export class PlayerController {
  /** Told about songs that could not be played. */
  onProblem: (message: string) => void = () => {};

  /** Whether the engine holds the current song. After a start of the app it does not. */
  private loaded = false;
  private failures = 0;
  private isVisible = true;
  private position = 0;
  /** Seconds of the current song that were actually heard. */
  private heard = 0;
  private counted = false;
  private savedQueue: QueueState = EMPTY_QUEUE;
  private savedPosition = '';

  constructor(
    private readonly engine: AudioEngine,
    private readonly library: PlayerLibrary,
    private readonly db: Database
  ) {
    engine.onEvent = (event) => this.onEngineEvent(event);
  }

  private get queue(): QueueState {
    return usePlayer.getState().queue;
  }

  private get track(): Track | undefined {
    const entry = currentEntry(this.queue);
    return entry && this.library.getTrack(entry.trackId);
  }

  /**
   * Plays a list, beginning with the song at `startIndex`. Without one it begins at the top, or
   * anywhere if shuffled. `shuffle` keeps its setting unless given.
   */
  playList(
    trackIds: readonly number[],
    context: QueueContext,
    options: { startIndex?: number; shuffle?: boolean } = {}
  ) {
    const playable = trackIds.filter((id) => this.isPlayable(id));
    if (playable.length === 0) return;
    const first = options.startIndex === undefined ? undefined : trackIds[options.startIndex];
    const startIndex = first === undefined ? undefined : Math.max(0, playable.indexOf(first));
    this.failures = 0;
    this.start(
      rules.startQueue(this.queue, {
        trackIds: playable,
        startIndex,
        context,
        shuffle: options.shuffle,
      })
    );
  }

  play() {
    const { track } = this;
    if (!track) return;
    this.failures = 0;
    if (!this.loaded) {
      if (!this.isPlayable(track.id)) return this.start(this.queue);
      this.load({ position: this.position });
    }
    this.engine.play();
  }

  pause() {
    this.engine.pause();
    this.save();
  }

  toggle() {
    if (usePlayer.getState().playing) this.pause();
    else this.play();
  }

  next() {
    this.failures = 0;
    const { queue, stopped } = rules.advance(this.queue, 'skip');
    if (stopped) this.finish();
    else this.start(queue);
  }

  previous() {
    this.failures = 0;
    this.start(this.position > RESTART_AFTER ? this.queue : this.goBack(this.queue));
  }

  seekTo(seconds: number) {
    const { duration } = usePlayer.getState();
    const position = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
    this.position = position;
    if (this.loaded) this.engine.seekTo(position);
    else usePlayer.setState({ position });
  }

  jumpTo(entryId: number) {
    this.failures = 0;
    this.start(rules.jumpTo(this.queue, entryId));
  }

  toggleShuffle() {
    this.change((queue) => rules.setShuffle(queue, !queue.shuffle));
  }

  cycleRepeat() {
    const next = { off: 'all', all: 'one', one: 'off' } as const;
    this.change((queue) => rules.setRepeat(queue, next[queue.repeat]));
  }

  playNext(trackIds: readonly number[]) {
    const playable = trackIds.filter((id) => this.isPlayable(id));
    this.change((queue) => rules.playNext(queue, playable));
  }

  addToQueue(trackIds: readonly number[]) {
    const playable = trackIds.filter((id) => this.isPlayable(id));
    this.change((queue) => rules.addToQueue(queue, playable));
  }

  moveInQueue(from: number, to: number) {
    this.change((queue) => rules.moveEntry(queue, from, to));
  }

  clearUpcoming() {
    this.change(rules.clearUpcoming);
  }

  removeFromQueue(entryId: number) {
    this.engine.catchUp();
    this.remove((entry) => entry.id === entryId);
  }

  /** Call after changes to the library: drops songs that are gone and shows new titles. */
  refresh() {
    if (this.queue.index === -1) return;
    this.engine.catchUp();
    this.remove((entry) => {
      const track = this.library.getTrack(entry.trackId);
      return !track || track.status === 'removed';
    });
    if (this.loaded) this.load();
    else usePlayer.setState({ duration: this.track?.duration ?? 0 });
  }

  /** Two tracks turned out to be the same song, which now goes by the id `to`. */
  replaceTrack(from: number, to: number) {
    this.publish({ queue: rules.replaceTrack(this.queue, from, to) });
  }

  /** Restores the queue of the last session, paused where it was. */
  restore() {
    const json = readSetting(this.db, QUEUE);
    if (!json) return;
    let saved: { entry?: unknown; position?: unknown } = {};
    try {
      saved = JSON.parse(readSetting(this.db, POSITION) ?? '{}') ?? {};
    } catch {
      // Then the queue starts at its first song.
    }
    const entryId = typeof saved.entry === 'number' ? saved.entry : null;
    const queue = rules.restoreQueue(json, entryId, (id) => this.isPlayable(id));
    this.savedQueue = queue;
    const isSameSong = currentEntry(queue)?.id === entryId;
    this.position = isSameSong && typeof saved.position === 'number' ? saved.position : 0;
    this.publish({ queue, playing: false, position: this.position });
  }

  /** While nobody is looking, the progress bar does not have to move. */
  setVisible(isVisible: boolean) {
    this.isVisible = isVisible;
    if (isVisible) {
      this.engine.catchUp();
      this.publish({ position: this.position });
    } else {
      this.save();
    }
  }

  /** Remembers the queue and the position for the next start. Cheap when nothing has changed. */
  save() {
    this.tryToSave(() => this.saveChanges());
  }

  /** Fails when the storage is full. The music goes on without it, and the next save tries again. */
  private tryToSave(work: () => void) {
    try {
      work();
    } catch (error) {
      console.warn('The player could not save.', error);
    }
  }

  private saveChanges() {
    const { queue, savedQueue } = this;
    if (
      queue.entries !== savedQueue.entries ||
      queue.sourceOrder !== savedQueue.sourceOrder ||
      queue.shuffle !== savedQueue.shuffle ||
      queue.repeat !== savedQueue.repeat ||
      queue.context !== savedQueue.context
    ) {
      writeSetting(this.db, QUEUE, rules.serializeQueue(queue));
      this.savedQueue = queue;
    }
    const position = JSON.stringify({
      entry: currentEntry(queue)?.id ?? null,
      position: Math.floor(this.position),
    });
    if (position !== this.savedPosition) {
      writeSetting(this.db, POSITION, position);
      this.savedPosition = position;
    }
  }

  private isPlayable(id: number): boolean {
    const track = this.library.getTrack(id);
    return track !== undefined && track.uri !== null && track.status !== 'removed';
  }

  /**
   * Goes back to the song at `key`, or to the one before the current. Songs whose file is gone stay
   * in the queue once they were passed, but the player does not hold them, so they do not count.
   */
  private goBack(queue: QueueState, key?: number): QueueState {
    const index = queue.entries.findIndex((entry) => entry.id === key);
    let target = index === -1 ? rules.retreat(queue) : { ...queue, index };
    while (target.index > 0 && !this.isPlayable(currentEntry(target)!.trackId)) {
      target = rules.retreat(target);
    }
    return target;
  }

  /** Makes the current song of `queue` the one to play, from its beginning. */
  private start(queue: QueueState, shouldPlay = true) {
    // The file may have disappeared since the song was queued.
    const missing: string[] = [];
    let current = currentEntry(queue);
    while (current && !this.isPlayable(current.trackId)) {
      const { trackId } = current;
      const title = this.library.getTrack(trackId)?.title;
      if (title) missing.push(title);
      const result = rules.removeEntries(queue, (entry) => entry.trackId === trackId);
      queue = result.queue;
      if (result.stopped) shouldPlay = false;
      current = currentEntry(queue);
    }
    if (missing.length === 1) this.onProblem(`The file of “${missing[0]}” is missing.`);
    if (missing.length > 1) this.onProblem(`The files of ${missing.length} songs are missing.`);
    if (!current) return this.stop();
    if (!shouldPlay) this.engine.pause();

    this.beginSong();
    this.publish({ queue, position: 0 });
    if (shouldPlay || this.loaded) this.load({ position: 0 });
    if (shouldPlay) this.engine.play();
  }

  /** Changes the queue around the current song, which goes on playing. */
  private change(update: (queue: QueueState) => QueueState) {
    // The player may have moved on a moment ago.
    this.engine.catchUp();
    const queue = update(this.queue);
    if (queue === this.queue) return;
    this.publish({ queue });
    if (this.loaded) this.load();
    if (!usePlayer.getState().playing) this.save();
  }

  private remove(matches: (entry: QueueEntry) => boolean) {
    const { playing } = usePlayer.getState();
    const { queue, removedCurrent, stopped } = rules.removeEntries(this.queue, matches);
    if (queue === this.queue) return;
    if (removedCurrent) {
      this.start(queue, playing && !stopped);
    } else {
      this.publish({ queue });
      if (this.loaded) this.load();
    }
    this.save();
  }

  /** The queue is over. Like a record, it goes back to its first song and waits. */
  private finish() {
    this.start({ ...this.queue, index: 0 }, false);
    this.save();
  }

  private stop() {
    this.engine.unload();
    this.loaded = false;
    this.position = 0;
    const { shuffle, repeat, nextId } = this.queue;
    usePlayer.setState({ ...STOPPED, queue: { ...EMPTY_QUEUE, shuffle, repeat, nextId } });
    this.save();
  }

  /** Hands the current song and its neighbours to the engine. */
  private load(start?: { position: number }) {
    const { before, after } = this.engine.reach;
    let { queue } = this;
    let upcoming = rules.upcomingEntries(queue, after);
    // Songs whose file is gone are dropped when their turn comes close, and not earlier: a file that
    // was moved looks missing for a moment while a scan is running.
    while (upcoming.some((entry) => !this.isPlayable(entry.trackId))) {
      const current = currentEntry(queue);
      const missing = new Set(
        upcoming.filter((entry) => entry !== current && !this.isPlayable(entry.trackId))
      );
      if (missing.size === 0) break;
      queue = rules.removeEntries(queue, (entry) => missing.has(entry)).queue;
      upcoming = rules.upcomingEntries(queue, after);
    }
    if (queue !== this.queue) this.publish({ queue });

    const previous = rules.previousEntries(queue, before, (entry) => this.isPlayable(entry.trackId));
    const entries = [...previous, currentEntry(queue)!, ...upcoming];
    this.engine.setLoopCurrent(queue.repeat === 'one');
    this.loaded = true;
    this.engine.show(entries.map((entry) => this.toItem(entry)), previous.length, start);
  }

  private toItem(entry: QueueEntry): EngineItem {
    const track = this.library.getTrack(entry.trackId);
    return {
      key: entry.id,
      uri: track?.uri ? this.library.resolveUri(track.uri) : '',
      title: track?.title ?? '',
      artist: track?.artist ?? null,
      album: track?.album ?? null,
      artworkUri: track?.artwork ? this.library.resolveUri(track.artwork) : null,
    };
  }

  private onEngineEvent(event: EngineEvent) {
    switch (event.type) {
      case 'moved': {
        let { queue } = this;
        for (let step = 0; step < event.by; step++) queue = rules.advance(queue, 'skip').queue;
        if (event.by < 0) queue = this.goBack(queue, event.key);
        this.beginSong();
        this.publish({ queue, position: 0 });
        this.load();
        this.save();
        break;
      }
      case 'status':
        this.onStatus(event);
        break;
      case 'finished': {
        const { queue, stopped } = rules.advance(this.queue, 'ended');
        if (stopped) this.finish();
        else this.start(queue);
        break;
      }
      case 'failed':
        this.onFailure();
        break;
    }
  }

  private onStatus({ playing, position, duration }: Extract<EngineEvent, { type: 'status' }>) {
    const state = usePlayer.getState();
    const before = this.position;
    this.position = position;
    const length = duration ?? this.track?.duration ?? 0;

    if (playing) {
      if (position > 1) this.failures = 0;
      // With repeat one the song starts over without any notice.
      if (position < before && before > length - 2) this.beginSong(position);
      this.countListening(position - before, length);
    }

    const change: Partial<PlayerState> = {};
    if (playing !== state.playing) change.playing = playing;
    if (length !== state.duration) change.duration = length;
    if (position !== state.position && this.isVisible) change.position = position;
    if (Object.keys(change).length > 0) usePlayer.setState(change);

    if (playing !== state.playing || this.isTimeToSave()) this.save();
  }

  private isTimeToSave(): boolean {
    if (this.queue.entries !== this.savedQueue.entries) return true;
    return Math.floor(this.position) % SAVE_EVERY === 0;
  }

  /** Counts a play once half of the song or 30 seconds were heard, whichever comes first. */
  private countListening(progress: number, length: number) {
    // Anything else is a jump and not listening.
    if (progress > 0 && progress < 2) this.heard += progress;
    if (this.counted || this.heard < (length > 0 ? Math.min(30, length / 2) : 30)) return;
    this.counted = true;
    const entry = currentEntry(this.queue);
    if (entry) this.tryToSave(() => this.library.recordPlay(entry.trackId));
  }

  private beginSong(position = 0) {
    this.position = position;
    this.heard = 0;
    this.counted = false;
  }

  private onFailure() {
    this.failures++;
    const title = this.track?.title ?? 'This song';
    const { queue, stopped } = rules.advance(this.queue, 'skip');
    if (stopped || this.failures >= MAX_FAILURES) {
      this.engine.unload();
      this.loaded = false;
      this.beginSong();
      usePlayer.setState({ playing: false, position: 0 });
      this.onProblem(
        this.failures >= MAX_FAILURES
          ? 'Several songs could not be played. Is the storage they are on still connected?'
          : `“${title}” could not be played.`
      );
      this.save();
      return;
    }
    this.onProblem(`“${title}” could not be played and was skipped.`);
    this.start(queue, usePlayer.getState().playing);
  }

  /** Updates what the interface shows. The length follows the song unless the engine knows better. */
  private publish(change: Partial<PlayerState>) {
    const before = currentEntry(this.queue)?.id;
    usePlayer.setState(change);
    const entry = currentEntry(this.queue);
    if (entry?.id !== before) usePlayer.setState({ duration: this.track?.duration ?? 0 });
  }
}
