import fs from 'node:fs';
import path from 'node:path';

import { StyleSheet } from 'react-native';

import { DiskPlatform } from '../support/diskPlatform';
import { FakeAudioDevice } from '../support/fakeAudio';
import { NodeDatabase } from '../support/nodeDatabase';
import { syntheticMp3 } from '../support/syntheticMp3';

type Library = typeof import('expo-router/testing-library') &
  typeof import('@testing-library/react-native');
type Element = ReturnType<Library['screen']['getByText']>;
type Name = string | RegExp;
type Dialog = { title: string; message: string; buttons: { text: string; onPress?: () => void }[] };

const MUSIC = 'content://com.android.externalstorage.documents/tree/primary%3AMusic/';

/** Android tells apps the address of a picked folder, not its path. */
class PhoneDisk extends DiskPlatform {
  override listFiles(...[source, ...rest]: Parameters<DiskPlatform['listFiles']>) {
    return super.listFiles({ ...source, uri: this.folder('Music') }, ...rest);
  }
}

const systemOfThisTest = process.env.EXPO_OS === 'ios' ? 'ios' : 'android';

/**
 * What the app runs on in a test: files, a database, a loudspeaker and the dialogs of the system.
 * It outlives the app, so a test can close the app and start it again.
 */
export class Phone {
  readonly disk = new PhoneDisk();
  audio = new FakeAudioDevice(systemOfThisTest);
  dialog: Dialog | null = null;
  /** Whether Android would allow access to audio files, and what it says about it now. */
  permission = { now: 'undetermined', answer: 'granted' };
  /** Typing opens it. The app has to close it. */
  isKeyboardOpen = false;
  isDatabaseDamaged = false;
  isStorageFull = false;
  private songs = 0;

  /** Stands in for `@/library/devicePlatform`. */
  readonly files = {
    devicePlatform: this.disk,
    pickFolder: async () => ({ uri: MUSIC }),
    /** For iOS, where the app copies the songs of a folder. */
    songsInFolder: () => {
      const folder = this.disk.folder('Music');
      return fs.readdirSync(folder).map((name) => path.join(folder, name));
    },
  };

  /** Stands in for `@/library/mediaLibrary`. The one for iOS needs no phone. */
  readonly mediaLibrary = systemOfThisTest === 'android' && {
    canScanDevice: true,
    getAudioPermission: async () => this.permission.now,
    requestAudioPermission: async () => (this.permission.now = this.permission.answer),
  };

  /** Stands in for `@/library/appStorage`. Songs copied into the app have a path inside it. */
  resolveUri(uri: string): string {
    const file = path.resolve(this.disk.root, uri);
    if (!this.audio.files.has(file)) this.audio.files.set(file, { duration: 60 });
    return file;
  }

  openDatabase() {
    if (this.isDatabaseDamaged) throw new Error('file is not a database');
    const db = new NodeDatabase(path.join(this.disk.root, 'crate.db'));
    const run = db.run.bind(db);
    db.run = (...args) => {
      if (this.isStorageFull) throw new Error('Error code 13: database or disk is full');
      return run(...args);
    };
    return db;
  }

  /** Puts a song into the folder that the user picks. */
  addSong(title: string, artist = 'The Testers', album = 'Test Album', lyrics?: string): string {
    const file = path.join(this.disk.folder('Music'), `${title}.mp3`);
    fs.writeFileSync(file, syntheticMp3({ title, artist, album, lyrics, seconds: 60 }, ++this.songs));
    this.audio.files.set(file, { duration: 60 });
    return file;
  }

  async startApp(initialUrl?: string): Promise<App> {
    Object.assign(globalThis, { phone: this });
    jest.resetModules();
    const { Alert, Keyboard } = require('react-native') as typeof import('react-native');
    jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {
      this.isKeyboardOpen = false;
    });
    jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
      this.dialog = { title: title ?? '', message: message ?? '', buttons: buttons as Dialog['buttons'] };
    });
    const library = require('expo-router/testing-library') as Library;
    await library.renderRouter('./src/app', { initialUrl });
    return new App(this, library);
  }

  /** Starts the app and picks the folder. */
  async startWithSongs(...titles: string[]): Promise<App> {
    for (const title of titles) this.addSong(title);
    const app = await this.startApp();
    await app.openTab('Add music');
    await app.tap(/^Choose a folder/);
    await app.waitFor(() => app.text('Last import'));
    await app.openTab('Songs');
    return app;
  }

  cleanUp() {
    this.disk.cleanUp();
  }
}

/** The running app, used the way a person would: by what is on the screen. */
export class App {
  constructor(
    private readonly phone: Phone,
    private readonly library: Library
  ) {}

  /** Lets the player report and the screens follow. */
  async settle() {
    await this.library.act(async () => this.phone.audio.settle());
  }

  async listen(seconds: number) {
    await this.library.act(async () => this.phone.audio.advance(seconds));
  }

  async waitFor(expectation: () => unknown) {
    await this.library.waitFor(expectation);
    await this.settle();
  }

  /** Finds a button that can be seen. Exact when given as a string. */
  button(name: Name): Element {
    return this.pick(this.library.screen.queryAllByRole('button', { name }), `button ${name}`);
  }
  checkbox(name: Name): Element {
    return this.pick(this.library.screen.queryAllByRole('checkbox', { name }), `checkbox ${name}`);
  }
  text(text: Name): Element {
    return this.pick(this.library.screen.queryAllByText(text), `text ${text}`);
  }
  shows(text: Name): boolean {
    return this.library.screen.queryAllByText(text).some(isVisible);
  }
  hasButton(name: Name): boolean {
    return this.library.screen.queryAllByRole('button', { name }).some(isVisible);
  }

  async tap(name: Name) {
    await this.press(this.button(name));
  }
  async press(element: Element) {
    try {
      await this.library.fireEvent.press(element);
    } catch (error) {
      // React Native hands errors in buttons to this handler. In a test it throws them again.
      await this.library.act(async () => ErrorUtils.getGlobalHandler()(error, true));
    }
    await this.settle();
  }
  /** Taps several times before the player can react. */
  async tapFast(name: Name, times: number) {
    for (let i = 0; i < times; i++) await this.library.fireEvent.press(this.button(name));
  }
  async hold(name: Name) {
    await this.library.fireEvent(this.button(name), 'longPress');
    await this.settle();
  }
  async type(label: string, text: string) {
    const field = this.pick(this.library.screen.queryAllByLabelText(label), `field ${label}`);
    this.phone.isKeyboardOpen = true;
    await this.library.fireEvent.changeText(field, text);
    await this.settle();
  }
  async openTab(name: string) {
    // iOS has no word for tabs and calls them buttons.
    const role = systemOfThisTest === 'ios' ? 'button' : 'tab';
    await this.press(this.pick(this.library.screen.queryAllByRole(role, { name }), `tab ${name}`));
  }
  async goBack() {
    await this.library.testRouter.back();
    await this.settle();
  }

  /** Answers the dialog of the system that is open. */
  async answer(text: string) {
    const button = this.phone.dialog!.buttons.find((candidate) => candidate.text === text);
    if (!button) throw new Error(`The dialog has no button "${text}".`);
    this.phone.dialog = null;
    await this.library.act(async () => button.onPress?.());
    await this.settle();
  }

  /** Titles of the songs listed on the screen, from top to bottom. */
  songs(): string[] {
    return this.labels(/^More options for /);
  }
  /** Titles of the songs that can be moved, from top to bottom. */
  movableSongs(): string[] {
    return this.labels(/^Move (?!to |up|down)/);
  }
  private labels(prefix: RegExp): string[] {
    return this.library.screen
      .queryAllByLabelText(prefix)
      .filter(isVisible)
      .map((element) => ({ element, top: topOf(element) }))
      .sort((a, b) => a.top - b.top)
      .map(({ element }) => String(element.props.accessibilityLabel).replace(prefix, ''));
  }

  /** Moves the seek bar and lets go. */
  async slideTo(seconds: number) {
    const slider = this.pick(this.library.screen.queryAllByLabelText('Position in the song'), 'seek bar');
    await this.library.fireEvent(slider, 'slidingStart', seconds);
    await this.library.fireEvent(slider, 'slidingComplete', seconds);
    await this.settle();
  }

  /** Puts a finger on the list and moves it, or lets go. */
  async drag(event: 'scrollBeginDrag' | 'scrollEndDrag') {
    const lists = this.library.screen.container.queryAll(({ type }) => type === 'RCTScrollView');
    await this.library.fireEvent(this.pick(lists, 'list'), event);
  }

  /** The movements of lists by the app itself, as distances from the top. */
  movements(): number[] {
    const { ScrollView } = require('react-native') as { ScrollView: { prototype: { scrollTo: jest.Mock } } };
    return ScrollView.prototype.scrollTo.mock.calls.map(([to]) => to.y);
  }
  scrolledTo(): number | undefined {
    return this.movements().at(-1);
  }

  /** What all seek bars say, also those on covered screens. The one that can be seen is the last. */
  seekBars(): string[] {
    return this.library.screen
      .queryAllByLabelText('Position in the song', { includeHiddenElements: true })
      .map((bar) => bar.props.accessibilityValue.text);
  }

  /** Lets the timers of the app run. The router's testing library has replaced the real ones. */
  async wait(milliseconds: number) {
    await this.library.act(async () => jest.advanceTimersByTime(milliseconds));
  }

  /** Leaves the app for a while, with the music on. */
  async leaveFor(seconds: number) {
    const { AppState } = require('react-native') as typeof import('react-native');
    const listeners = jest.mocked(AppState.addEventListener).mock.calls;
    const report = listeners.find(([type]) => type === 'change')![1];
    await this.library.act(async () => report('background'));
    await this.library.act(async () => this.phone.audio.advance(seconds, { asleep: true }));
    await this.library.act(async () => report('active'));
    await this.settle();
  }

  /** The line of the lyrics that is highlighted. */
  currentLine(): string | null {
    const lines = this.library.screen.queryAllByRole('button', { selected: true }).filter(isVisible);
    if (lines.length > 1) throw new Error('Several lines are highlighted at once.');
    return lines.length === 1 ? textOf(lines[0]!) : null;
  }

  /** Ends the app the way Android does, without a word. */
  async kill() {
    await this.library.cleanup();
    const { files } = this.phone.audio;
    this.phone.audio = new FakeAudioDevice(systemOfThisTest);
    for (const [uri, file] of files) this.phone.audio.files.set(uri, file);
  }

  /** The topmost match that can be seen. */
  private pick(matches: Element[], what: string): Element {
    const match = matches.filter(isVisible).at(-1);
    if (!match) throw new Error(`Not on the screen: ${what}`);
    return match;
  }
}

function textOf(element: Element): string {
  return element.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

/** Where the row of an element is. Long lists reuse rows, so they are not in order by themselves. */
function topOf(element: Element): number {
  for (let parent: Element | null = element; parent; parent = parent.parent) {
    const style = StyleSheet.flatten(parent.props.style);
    if (style?.position === 'absolute' && typeof style.top === 'number') return style.top;
  }
  return 0;
}

/** Whether an element is on the topmost screen. The ones below stay in memory. */
function isVisible(element: Element): boolean {
  for (let child = element; child.parent; child = child.parent) {
    const { parent } = child;
    if (child.type !== 'RNSScreen') continue;
    if (child.props.activityState === 0) return false;
    const screens = parent.children.filter((it) => typeof it !== 'string' && it.type === 'RNSScreen');
    if (parent.type === 'RNSScreenStack' && screens.at(-1) !== child) return false;
  }
  return true;
}
