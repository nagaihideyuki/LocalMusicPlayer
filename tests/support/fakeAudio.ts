import type { AudioMetadata, AudioPlaylistStatus } from 'expo-audio';

/**
 * Stand-in for the native half of expo-audio's `AudioPlaylist`, for tests without a phone.
 *
 * It follows the Kotlin and Swift sources of expo-audio 58 and the rules of Media3 ExoPlayer,
 * including the inconvenient ones: events arrive late, an error is final, the lock screen belongs to
 * one playlist at a time, and asking for the loop mode on Android throws.
 */

export type FakeFile = {
  duration: number;
  /** Where the file is damaged. 0 means that it cannot be played at all. */
  brokenAt?: number;
};

type Source = { uri: string };
type State = 'idle' | 'buffering' | 'ready' | 'ended';
type Event = AudioPlaylistStatus & { error?: { message: string; code: number } };
type Sound = { uri: string; from: number; to: number };

const STEP = 0.5;

export class FakeAudioDevice {
  readonly files = new Map<string, FakeFile>();
  readonly playlists: FakePlaylist[] = [];
  /** Everything that came out of the speaker. Each interruption begins a new entry. */
  readonly sound: Sound[] = [];
  /** What the lock screen shows, which is also what keeps the app alive in the background. */
  lockScreen: { owner: FakePlaylist; metadata: AudioMetadata } | null = null;
  /** How often the foreground service ended. */
  serviceStops = 0;
  /** False while another app, such as a phone call, has the audio. */
  hasFocus = true;
  /** Loads files within the call that asks for them. Otherwise loading takes until `settle`. */
  loadsAtOnce = false;
  now = 1_000_000;

  private readonly events: (() => void)[] = [];

  constructor(readonly platform: 'android' | 'ios' = 'android') {}

  /** The playlist that is in use. */
  get active(): FakePlaylist | undefined {
    return this.playlists.findLast((playlist) => !playlist.isReleased);
  }

  readonly createPlaylist = (options: {
    sources: Source[];
    loop: AudioPlaylistStatus['loop'];
  }): FakePlaylist => {
    const playlist = new FakePlaylist(this, options.sources, options.loop);
    this.playlists.push(playlist);
    return playlist;
  };

  queueEvent(event: () => void) {
    this.events.push(event);
  }

  /** Hands all waiting events to the app and lets songs load, until nothing is left to do. */
  settle() {
    for (let round = 0; ; round++) {
      if (round > 500) throw new Error('The app and the player keep each other busy forever.');
      for (const event of this.events.splice(0)) event();
      for (const playlist of this.playlists) playlist.finishLoading();
      if (this.events.length === 0) return;
    }
  }

  /** Lets time pass. While `asleep`, the app hears of nothing until the end. */
  advance(seconds: number, options: { asleep?: boolean } = {}) {
    if (!options.asleep) this.settle();
    for (let left = seconds; left > 1e-9; left -= STEP) {
      const step = Math.min(STEP, left);
      this.now += step * 1000;
      for (const playlist of this.playlists) playlist.finishLoading();
      for (const playlist of this.playlists) playlist.tick(step);
      if (!options.asleep) this.settle();
    }
    this.settle();
  }

  /** What Android does when a call comes in, and when it ends. */
  loseFocus() {
    this.hasFocus = false;
    for (const playlist of this.playlists) if (!playlist.isReleased) playlist.interrupt();
  }

  regainFocus() {
    this.hasFocus = true;
    for (const playlist of this.playlists) if (!playlist.isReleased) playlist.resumeAfterInterruption();
  }
}

export class FakePlaylist {
  isReleased = false;
  private list: Source[];
  private index = 0;
  private position = 0;
  private state: State;
  private playWhenReady = false;
  private isPausedByFocusLoss = false;
  private isActiveForLockScreen = false;
  private listener: ((event: Event) => void) | null = null;
  private isNewSound = true;

  constructor(
    private readonly device: FakeAudioDevice,
    sources: Source[],
    private loopMode: AudioPlaylistStatus['loop']
  ) {
    this.list = [...sources];
    this.state = sources.length > 0 ? 'buffering' : 'ended';
    this.emit();
    if (device.loadsAtOnce) this.finishLoading();
  }

  // What tests look at.

  get uris() {
    return this.list.map((source) => source.uri);
  }
  get currentUri() {
    return this.list[this.index]?.uri;
  }
  get isPlaying() {
    return this.state === 'ready' && this.playWhenReady;
  }

  // What the app can call.

  get currentIndex() {
    this.assertAlive();
    return this.index;
  }
  get isLoaded() {
    this.assertAlive();
    return this.state === 'ready';
  }
  get loop() {
    if (this.device.platform === 'android') throw new Error('Player is accessed on the wrong thread.');
    return this.loopMode;
  }
  set loop(mode) {
    this.assertAlive();
    this.loopMode = mode;
    this.emit();
  }

  get currentStatus(): AudioPlaylistStatus {
    this.assertAlive();
    return {
      id: 'fake',
      currentIndex: this.index,
      trackCount: this.list.length,
      currentTime: this.position,
      duration: this.state === 'ready' || this.state === 'ended' ? (this.file?.duration ?? 0) : 0,
      playing: this.isPlaying,
      isBuffering: this.state === 'buffering',
      isLoaded: this.state === 'ready' || this.state === 'ended',
      playbackRate: 1,
      muted: false,
      volume: 1,
      loop: this.loopMode,
      didJustFinish: false,
    };
  }

  addListener(name: string, listener: (event: Event) => void) {
    if (name !== 'playlistStatusUpdate') throw new Error(`Unexpected event "${name}"`);
    this.listener = listener;
    return { remove: () => (this.listener = null) };
  }

  play() {
    this.assertAlive();
    if (!this.device.hasFocus) {
      this.isPausedByFocusLoss = true;
      return;
    }
    this.playWhenReady = true;
    this.emit();
  }

  pause() {
    this.assertAlive();
    this.isPausedByFocusLoss = false;
    this.playWhenReady = false;
    this.emit();
  }

  skipTo(index: number) {
    this.assertAlive();
    if (index < 0 || index >= this.list.length) return;
    this.goTo(index);
  }

  seekTo(seconds: number): Promise<void> {
    this.assertAlive();
    this.position = seconds;
    this.isNewSound = true;
    if (this.state !== 'idle') this.state = 'buffering';
    this.emit();
    return Promise.resolve();
  }

  add(source: Source) {
    this.assertAlive();
    this.list.push(source);
    this.emit();
  }

  insert(source: Source, index: number) {
    this.assertAlive();
    if (this.device.platform === 'ios') throw new Error('On iOS this restarts the current song.');
    this.list.splice(index, 0, source);
    if (index <= this.index) this.index++;
    this.emit();
  }

  remove(index: number) {
    this.assertAlive();
    if (index === this.index) throw new Error('This cuts off the current song.');
    if (index < this.index && this.device.platform === 'ios') {
      throw new Error('On iOS this restarts the current song.');
    }
    if (index < 0 || index >= this.list.length) return;
    this.list.splice(index, 1);
    if (index < this.index) this.index--;
    this.emit();
  }

  clear() {
    this.assertAlive();
    this.playWhenReady = false;
    this.list = [];
    this.index = 0;
    this.position = 0;
    this.state = 'ended';
    this.emit({ didJustFinish: this.device.platform === 'android' });
  }

  setActiveForLockScreen(active: boolean, metadata: AudioMetadata) {
    this.assertAlive();
    if (!active) return this.clearLockScreenControls();
    this.isActiveForLockScreen = true;
    // The service is bound in the background and then takes over from the playlist before.
    this.metadata = metadata;
    this.device.queueEvent(() => {
      if (!this.isActiveForLockScreen || this.isReleased) return;
      const before = this.device.lockScreen?.owner;
      if (before && before !== this) before.isActiveForLockScreen = false;
      this.device.lockScreen = { owner: this, metadata: this.metadata! };
    });
  }
  private metadata: AudioMetadata | null = null;

  updateLockScreenMetadata(metadata: AudioMetadata) {
    this.assertAlive();
    if (!this.isActiveForLockScreen) return;
    this.metadata = metadata;
    if (this.device.lockScreen?.owner === this) this.device.lockScreen.metadata = metadata;
  }

  clearLockScreenControls() {
    if (!this.isActiveForLockScreen) return;
    this.isActiveForLockScreen = false;
    // The Kotlin code ends the service without checking whose controls it is showing.
    this.device.lockScreen = null;
    this.device.serviceStops++;
  }

  destroy() {
    this.assertAlive();
    this.clearLockScreenControls();
  }

  release() {
    this.assertAlive();
    this.clearLockScreenControls();
    this.isReleased = true;
    this.listener = null;
  }

  // What the user can do outside the app, and what happens by itself.

  pressNext() {
    if (this.index < this.list.length - 1) this.goTo(this.index + 1);
    else if (this.loopMode === 'all') this.goTo(0);
  }

  pressPrevious() {
    if (this.index > 0) this.goTo(this.index - 1);
  }

  interrupt() {
    if (!this.isPlaying) return;
    this.pause();
    this.isPausedByFocusLoss = true;
  }

  resumeAfterInterruption() {
    if (!this.isPausedByFocusLoss) return;
    this.isPausedByFocusLoss = false;
    this.play();
  }

  finishLoading() {
    if (this.isReleased || this.state !== 'buffering' || this.list.length === 0) return;
    const { file } = this;
    if (!file || (file.brokenAt !== undefined && this.position >= file.brokenAt)) return this.fail();
    if (this.position >= file.duration) return this.endOfSong(file);
    this.state = 'ready';
    this.emit();
  }

  tick(seconds: number) {
    const { file } = this;
    if (this.isReleased || !this.isPlaying || !file) return;
    const end = Math.min(this.position + seconds, file.brokenAt ?? file.duration, file.duration);
    this.hear(this.position, end);
    this.position = end;
    if (file.brokenAt !== undefined && end >= file.brokenAt) this.fail();
    else if (end >= file.duration) this.endOfSong(file);
    else this.emit();
  }

  private get file(): FakeFile | undefined {
    return this.device.files.get(this.currentUri ?? '');
  }

  private hear(from: number, to: number) {
    const last = this.device.sound.at(-1);
    if (last && !this.isNewSound && last.uri === this.currentUri) last.to = to;
    else this.device.sound.push({ uri: this.currentUri!, from, to });
    this.isNewSound = false;
  }

  private goTo(index: number) {
    this.index = index;
    this.position = 0;
    this.isNewSound = true;
    // A player that has failed stays that way.
    if (this.state !== 'idle') this.state = 'buffering';
    this.emit();
    if (this.device.loadsAtOnce) this.finishLoading();
  }

  private endOfSong(file: FakeFile) {
    if (this.loopMode === 'single') this.goTo(this.index);
    else if (this.index < this.list.length - 1) this.goTo(this.index + 1);
    else {
      this.state = 'ended';
      this.position = file.duration;
      this.emit({ didJustFinish: true });
    }
  }

  private fail() {
    // iOS keeps quiet about it.
    if (this.device.platform === 'ios') return;
    this.state = 'idle';
    this.emit({ error: { message: 'Source error', code: 2000 } });
    this.emit();
  }

  private emit(extra: Partial<Event> = {}) {
    const event = { ...this.currentStatus, ...extra };
    this.device.queueEvent(() => this.listener?.(event));
  }

  private assertAlive() {
    if (this.isReleased) throw new Error('This playlist has been released.');
  }
}
