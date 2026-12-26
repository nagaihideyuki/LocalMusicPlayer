import {
  createAudioPlaylist,
  setAudioModeAsync,
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistStatus,
} from 'expo-audio';

import type { AudioEngine, EngineEvent, EngineItem } from './AudioEngine';

/** The error is sent, but missing from the types of expo-audio 58. */
type StatusEvent = AudioPlaylistStatus & { error?: { message?: string | null } };

const UPDATE_INTERVAL = 500;
const LOCK_SCREEN_CONTROLS = { showNextTrack: true, showPreviousTrack: true };

const toSource = (item: EngineItem) => ({ uri: item.uri });

const isSameSource = (a: EngineItem | undefined, b: EngineItem | undefined) =>
  a?.key === b?.key && a?.uri === b?.uri;

const toMetadata = (item: EngineItem): AudioMetadata => ({
  title: item.title,
  artist: item.artist ?? undefined,
  albumTitle: item.album ?? undefined,
  artworkUrl: item.artworkUri ?? undefined,
});

/**
 * Plays through expo-audio, which uses Media3 ExoPlayer with a media session and a foreground
 * service on Android and AVQueuePlayer on iOS.
 *
 * Events are only taken as a hint that something changed, because an event can be older than the
 * last command. What counts is what the player says when asked.
 */
export class ExpoAudioEngine implements AudioEngine {
  onEvent: (event: EngineEvent) => void = () => {};
  readonly reach: AudioEngine['reach'];

  private playlist: AudioPlaylist | null = null;
  private subscription: { remove(): void } | null = null;
  /** What the playlist holds, in its order. */
  private items: EngineItem[] = [];
  /** Where the playlist was when it was last asked. */
  private index = 0;
  /** Whether music is supposed to play. Holds on while a song is still loading. */
  private playing = false;
  private position = 0;
  private seek: { to: number } | null = null;
  private loop = false;
  private onLockScreen = false;
  private lockScreenItem: string | null = null;
  private startedAt = 0;
  /** The song that was given a second try, and where. */
  private retry: { key: number; position: number } | null = null;
  /** Broken playlists that may still hold the foreground service. */
  private replaced: AudioPlaylist[] = [];
  private watchdog: ReturnType<typeof setTimeout> | undefined;

  /**
   * On iOS, any change at or before the current song makes expo-audio rebuild its queue, which
   * starts the song again. There the app only ever changes what comes after it.
   */
  constructor(private readonly isIos = process.env.EXPO_OS === 'ios') {
    // Songs before the current one cannot be added later on iOS, but cost nothing there.
    this.reach = isIos ? { before: 50, after: 5 } : { before: 2, after: 3 };
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      // Takes the audio over for good, as a music player does: others pause and do not resume.
      interruptionMode: 'doNotMixPersistent',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    }).catch((error) => console.warn('The audio mode could not be set.', error));
  }

  show(items: readonly EngineItem[], index: number, start?: { position: number }) {
    const known = this.playlist ? this.locate(items[index]!.key) : -1;
    if (known === -1) {
      this.load(items, index);
    } else if (start || known !== this.index) {
      this.index = known;
      this.playlist!.skipTo(known);
      this.begin();
    }
    this.matchNeighbours(items, index);
    this.updateLockScreen();
    if (start && start.position > 0) this.seekTo(start.position);
    // A player that was just opened or emptied is paused.
    if (known === -1 && this.playing) this.playlist!.play();
  }

  play() {
    if (!this.playlist) return;
    this.playing = true;
    if (!this.onLockScreen) {
      // This also starts the foreground service, without which Android ends the music after a few
      // minutes in the background.
      this.onLockScreen = true;
      this.takeLockScreen();
    }
    this.playlist.play();
    this.watchLoading();
    this.update();
  }

  pause() {
    this.playing = false;
    this.playlist?.pause();
    this.update();
  }

  seekTo(seconds: number) {
    if (!this.playlist) return;
    const seek = { to: seconds };
    this.seek = seek;
    this.position = seconds;
    const done = () => {
      if (this.seek !== seek) return;
      this.seek = null;
      this.update();
    };
    this.playlist.seekTo(seconds).then(done, done);
    this.update();
  }

  setLoopCurrent(loop: boolean) {
    // Remembered here, because asking the playlist for its mode throws on Android: expo-audio reads
    // it on the wrong thread.
    if (loop === this.loop) return;
    this.loop = loop;
    if (this.playlist) this.playlist.loop = loop ? 'single' : 'none';
  }

  catchUp() {
    this.update();
  }

  unload() {
    this.retire();
    this.releaseReplaced();
    this.items = [];
    this.index = 0;
    this.playing = false;
    this.onLockScreen = false;
    this.retry = null;
  }

  /** The slot closest to the current one, as repeating a short queue can fill several with one key. */
  private locate(key: number): number {
    for (const near of [this.index, this.index + 1, this.index - 1]) {
      if (this.items[near]?.key === key) return near;
    }
    return this.items.findIndex((item) => item.key === key);
  }

  /** Switches to a song that the playlist does not hold yet. */
  private load(items: readonly EngineItem[], index: number) {
    const current = items[index]!;
    if (this.isIos) {
      if (this.playlist) {
        this.playlist.clear();
        for (const item of items) this.playlist.add(toSource(item));
        this.items = [...items];
        this.index = index;
      } else {
        this.open(items, index);
      }
      if (index > 0) this.playlist!.skipTo(index);
    } else if (this.playlist) {
      // Added behind the others and jumped to, so that the player never runs empty. An empty player
      // would give up the audio focus and flash a paused notification.
      this.playlist.add(toSource(current));
      this.index = this.items.push(current) - 1;
      this.playlist.skipTo(this.index);
    } else {
      // Only this song to begin with: the player starts loading the first one in the list at once,
      // and if that file were gone, the error would hit the song that is fine.
      this.open([current], 0);
    }
    this.begin();
  }

  private open(items: readonly EngineItem[], index: number) {
    this.items = [...items];
    this.index = index;
    this.playlist = createAudioPlaylist({
      sources: items.map(toSource),
      updateInterval: UPDATE_INTERVAL,
      loop: this.loop ? 'single' : 'none',
    });
    this.subscription = this.playlist.addListener('playlistStatusUpdate', (event: StatusEvent) => {
      if (event.error) this.recover(event.error.message ?? 'Unknown error');
      else this.update(event.didJustFinish);
    });
    if (this.onLockScreen) this.takeLockScreen();
  }

  private begin() {
    this.position = 0;
    this.seek = null;
    this.startedAt = Date.now();
    this.watchLoading();
  }

  /** Corrects the songs around the current one and leaves the current one alone. */
  private matchNeighbours(items: readonly EngineItem[], index: number) {
    const playlist = this.playlist!;

    const after = items.slice(index + 1);
    let same = 0;
    while (same < after.length && isSameSource(this.items[this.index + 1 + same], after[same])) same++;
    for (let i = this.items.length - 1; i > this.index + same; i--) playlist.remove(i);
    for (const item of after.slice(same)) playlist.add(toSource(item));

    let before = this.items.slice(0, this.index);
    if (!this.isIos) {
      const wanted = items.slice(0, index);
      same = 0;
      while (same < wanted.length && isSameSource(before.at(-1 - same), wanted.at(-1 - same))) same++;
      for (let i = before.length - same; i > 0; i--) playlist.remove(0);
      for (const item of wanted.slice(0, wanted.length - same).reverse()) {
        playlist.insert(toSource(item), 0);
      }
      before = wanted;
    }

    this.items = [...before, items[index]!, ...after];
    this.index = before.length;
  }

  private update(justFinished = false) {
    const { playlist } = this;
    if (!playlist) return;
    let status = playlist.currentStatus;
    // Seen on iOS for a moment while another song is being loaded.
    if (status.trackCount === 0) return;

    if (status.currentIndex !== this.index) {
      const by = status.currentIndex - this.index;
      this.index = status.currentIndex;
      this.begin();
      this.onEvent({ type: 'moved', by, key: this.items[this.index]!.key });
      if (this.playlist !== playlist) return;
      status = playlist.currentStatus;
    }

    // While a song loads, the player reports that it is not playing, although it will in a moment.
    const isSettled = status.isLoaded && !status.isBuffering;
    if (isSettled) this.playing = status.playing;
    this.position = this.seek ? this.seek.to : status.currentTime;

    const isLast = this.index === this.items.length - 1;
    // An end reported right after a start belongs to the song before.
    if (justFinished && isLast && !status.playing && Date.now() - this.startedAt > 300) {
      this.playing = false;
      this.onEvent({ type: 'finished' });
      return;
    }

    if (isSettled && this.playing && Date.now() - this.startedAt > 1000) {
      this.releaseReplaced();
      if (this.retry && this.position > this.retry.position + 2) this.retry = null;
    }
    this.onEvent({
      type: 'status',
      playing: this.playing,
      position: this.position,
      duration: status.duration > 0 ? status.duration : null,
    });
  }

  /**
   * After an error the native player is stuck for good, so it is replaced.
   *
   * The song gets a second try where it stopped, since decoders do fail for passing reasons, for
   * example when headphones are plugged in. If it fails again, the song is to blame.
   */
  private recover(message: string) {
    const { currentIndex: index, currentTime } = this.playlist!.currentStatus;
    const { key } = this.items[index]!;
    const by = index - this.index;
    const failedAgain = this.retry?.key === key;

    this.retire();
    if (failedAgain) {
      this.retry = null;
      this.items = [];
      this.index = 0;
      this.onEvent({ type: 'failed', message });
      return;
    }
    this.index = index;
    this.retry = { key, position: currentTime };
    if (by !== 0) this.onEvent({ type: 'moved', by, key });
    else this.show(this.items, index, { position: currentTime });
  }

  /** Puts the playlist aside. It must not be released before the next one has the lock screen. */
  private retire() {
    this.subscription?.remove();
    this.subscription = null;
    clearTimeout(this.watchdog);
    this.seek = null;
    if (this.playlist) this.replaced.push(this.playlist);
    this.playlist = null;
    if (this.replaced.length > 3) this.release(this.replaced.shift()!);
  }

  private releaseReplaced() {
    for (const playlist of this.replaced.splice(0)) this.release(playlist);
  }

  private release(playlist: AudioPlaylist) {
    // Also takes the controls off the lock screen, if this playlist still has them.
    playlist.destroy();
    playlist.release();
  }

  private takeLockScreen() {
    const metadata = toMetadata(this.items[this.index]!);
    this.lockScreenItem = JSON.stringify(metadata);
    this.playlist!.setActiveForLockScreen(true, metadata, LOCK_SCREEN_CONTROLS);
  }

  private updateLockScreen() {
    if (!this.onLockScreen) return;
    const metadata = toMetadata(this.items[this.index]!);
    const item = JSON.stringify(metadata);
    if (item === this.lockScreenItem) return;
    this.lockScreenItem = item;
    this.playlist!.updateLockScreenMetadata(metadata);
  }

  /** iOS says nothing when a file cannot be played. */
  private watchLoading() {
    if (!this.isIos) return;
    clearTimeout(this.watchdog);
    if (!this.playing) return;
    const { playlist, index } = this;
    this.watchdog = setTimeout(() => {
      const isStuck = this.playlist === playlist && this.index === index && !playlist?.isLoaded;
      if (isStuck && this.playing) this.recover('The file could not be opened.');
    }, 5000);
  }
}
