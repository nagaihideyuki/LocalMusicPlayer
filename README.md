# Crate

An offline music player for Android and iOS. It plays the music files on your phone: MP3, FLAC, M4A,
AAC, WAV, OGG and Opus. Lyrics from the tags of a song, or from a `.lrc` file next to it, move with the
music. No account, no streaming, and in Android release builds no network access.

Made with Expo SDK 58, React Native 0.88 and TypeScript. Android is the main target.
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how it works inside.

**Expo Go cannot run this app.** Music in the background needs entries in the Android manifest that Expo
Go does not have, so you build your own app once and then develop with it just as fast.

## Set up

The commands are for Linux and macOS. You need:

- Node.js 22.13 or later
- JDK 17
- Android Studio, or only its command line tools, with these packages:

```bash
sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;37.0.0" "ndk;27.1.12297006" "cmake;3.30.5"
```

Tell the build where the Android SDK is. This is the default place on Linux; on a Mac it is
`$HOME/Library/Android/sdk`:

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
```

```bash
export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
```

Then install the project. This also repairs four faults in expo-audio, which
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#the-patch-to-expo-audio) explains:

```bash
npm ci
```

## Run it while developing

On the phone, turn on USB debugging in the developer options, connect it, and confirm the question on its
screen. For an emulator, create one in Android Studio's Device Manager and start it. This lists what is
connected:

```bash
adb devices
```

Build the development app, install it and start it. The first build takes several minutes:

```bash
npx expo run:android
```

With several devices connected, choose one:

```bash
npx expo run:android --device
```

From then on this is enough, until you change native packages or `app.config.ts`:

```bash
npx expo start --dev-client
```

The app loads its JavaScript from your computer, so both have to be in the same network. If the phone says
"There was a problem loading the project", this sends it through the USB cable instead:

```bash
npx expo start --dev-client --localhost --android
```

## Build an APK

Generate the Android project. Everything in `android/` comes from `app.config.ts`, so never edit it by hand:

```bash
npx expo prebuild --platform android
```

A release build stands alone and needs no computer:

```bash
(cd android && ./gradlew :app:assembleRelease)
```

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

For a smaller and faster build, name only the processor type of your phone. Nearly every phone is
`arm64-v8a`, the emulator on a PC is `x86_64`:

```bash
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a)
```

The release build is signed with Android's debug key. That is fine for your own phone. Before you publish,
create your own key and change the name and the application ID at the top of `app.config.ts`.

## Test

Types, code rules and all tests, in about a minute:

```bash
npm run verify
```

One part at a time:

```bash
npx jest --selectProjects logic
```

```bash
npx jest --selectProjects android ios
```

Other random sequences of actions than the usual ones:

```bash
SEED=7 npm test
```

| Asked for | Where |
| --- | --- |
| Library and playlists after a restart | `tests/logic/persistence.test.ts`, `tests/ui/playlists.test.tsx` |
| 5,000 songs, then 1,000 new, 300 copied, 200 deleted and 100 renamed ones at once | `tests/logic/largeLibrary.test.ts` |
| Duplicates, missing tags and covers, damaged files | `tests/logic/importer.test.ts`, `tests/logic/audioFile.test.ts` |
| Rapid track switching | `tests/logic/player.test.ts`, `tests/ui/player.test.tsx` |
| Lyrics in `USLT`, `SYLT` and other tags, encodings, `.lrc` files | `tests/logic/lyrics.test.ts` |
| Lyrics that follow the music, tap to seek, scrolling by hand, rapid switching | `tests/ui/lyrics.test.tsx` |
| Shuffle, repeat, removing the current song | `tests/logic/queue.test.ts`, `tests/logic/player.test.ts` |

These tests run on the computer. They use the real database, importer and screens, but a simulated audio
player. What only a phone can show is on the list below.

## Check on a phone

An emulator with Android 14 has passed this list, with simulated calls, keys and headphones, and with 15
minutes in Android's deepest sleep instead of an hour. It had no hardware acceleration and was too slow to
play MP3 without gaps. So lyrics were followed with WAV files there, and those of MP3 files mostly while
paused. Only a real phone can show how it sounds, how Bluetooth behaves and whether the battery saver of
its maker leaves the music alone.

1. **Import.** Choose a folder, then "Scan this device", then a single file. Look at titles and covers.
2. **Screen off.** Start an album, lock the phone and leave it for an hour.
3. **Controls.** Use the lock screen, the notification and a headset.
4. **Interruptions.** Let someone call, let a notification arrive, turn Bluetooth off while playing.
5. **Restart.** Swipe the app out of Recents and open it again: queue and position are still there.
6. **Lyrics.** Play a song that has some and choose "Lyrics" under the player. Tap a line, scroll with a
   finger, skip to the next song, lock the phone for a while: the bright line is always the one you hear.

## Known limits

- **Swiping the app out of Recents pauses the music.** expo-audio does this. Going to the home screen or
  locking the phone does not.
- After Android has ended the app completely, the headset button does not start it again.
- Android does not let apps have the top folder of the storage or "Download" itself. Folders inside work,
  and so does "Scan this device".
- Before Android 8.1, a phone may come without a decoder for FLAC. The app then passes over the song.
- **Lyrics come from your files only.** Many MP3 files have none, or have them without times. Then there is
  nothing to follow and nothing to tap.
- If a song has lyrics inside and a `.lrc` file next to it, the ones with times win. If both or neither have
  times, the ones inside do.
- A `.lrc` file has to be in UTF-8, UTF-16 or Windows Latin. Old files in Shift JIS or GBK show wrong letters.
  Songs that were added as single files, and all songs on iOS, are copied without the `.lrc` file next to them.
- MP3 files with a variable bit rate normally say so at their beginning. In one that does not, Android's
  player guesses the length wrong, and jumps, also those to a line of the lyrics, can miss by many seconds.
- If another app changes the tags inside a file, a chosen folder does not notice. "Scan this device" does.
- Android's own backup may copy the app's data, up to 25 MB, to the user's Google account. To prevent that,
  set `allowBackup: false` under `android` in `app.config.ts`.
- **iOS** gives apps no access to the music of other apps, and takes back access to a folder when the app
  closes. So songs are copied into the app there. The iOS version is written and passes its tests, but has
  never been built with Xcode.

## Licence

[MIT](LICENSE). The libraries it uses have their own licences.
