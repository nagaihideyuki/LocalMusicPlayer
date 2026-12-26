# How Crate is built

Crate plays music files that are already on the phone. It never uses the network: release builds for
Android do not even ask for the permission.

## The parts

```
src/app, src/components        screens; read the stores, give commands
  │ commands                             ▲ state
  ▼                                      │
src/actions.ts                 what menus offer, and the message afterwards
  │                                      │
  ├─► library/LibraryController ─────────┤  stores/libraryStore
  │     library/importer                 │
  │     library/LyricsFinder             │  hooks/useLyrics, hooks/useActiveLine
  │     db/*  (SQLite)                   │
  │                                      │
  └─► audio/PlayerController ────────────┘  stores/playerStore
        audio/queue            rules for shuffle, repeat and removal, as pure functions
        audio/ExpoAudioEngine  the only file that knows expo-audio
```

Four rules hold everywhere:

- **Database first.** A command writes to SQLite and then updates the store, so the screen always
  shows what a restart would show. A random test checks exactly that.
- **All or nothing.** Each command is one transaction.
- **Controllers live outside React** (`src/services.ts`). On Android the music goes on after the
  screens are gone, and so must the code that picks the next song.
- **Device code is thin and replaceable.** `devicePlatform`, `appStorage`, `mediaLibrary` and
  `expoDatabase` are the only files that touch the phone. Tests replace them and run the rest for real.

## Audio

### Why expo-audio and not react-native-track-player

React Native 0.88 only has the New Architecture. `react-native-track-player` 4.1.2 does not work
there without patches: its native methods return a coroutine job, which React Native's module loader
rejects. Its successor `@rntp/player` has a restrictive licence. `expo-audio` 58 brings what this app
needs: a playlist player without gaps, a media session with lock screen controls, a foreground service
and audio focus. It is Media3 ExoPlayer on Android and AVQueuePlayer on iOS.

If that decision ever changes, write another `AudioEngine`. Nothing else knows which player is used.

### Who does what

| Part | Job |
| --- | --- |
| `queue.ts` | Holds the whole queue as data. Songs queued by hand stay ahead of the rest of the list. |
| `PlayerController` | Applies the rules, saves the queue, counts plays, passes over broken files. |
| `ExpoAudioEngine` | Gives the native player the current song and a few neighbours, and reports back. |

The native player never sees the whole queue, only 2 songs before and 3 after the current one (5 after
on iOS). It can go on by itself while the app is asleep, and a queue of thousands of songs stays out of
its memory. Each time it moves on, the neighbours are filled up again.

### What the expo-audio source says

These findings explain code that looks odd otherwise. They were read in version 58.0.12, so check them
again when you upgrade.

- An event can be older than the last command. Events only say *that* something changed; the state is
  always read from the player.
- After an error, the Android player is stuck for good. It is replaced, and the song gets one second
  try before it is skipped. The old player is released only once the new one has the lock screen,
  because releasing it earlier ends the foreground service.
- iOS reports no errors at all. A timer notices songs that do not load within 5 seconds.
- On iOS, inserting, skipping or removing at or before the current song rebuilds the queue and starts
  the song again. There the app only changes what comes after it.
- Reading `playlist.loop` throws on Android, so the engine remembers the value.
- Lock screen covers must be `file://` addresses, so covers are stored as files.

### The patch to expo-audio

`patches/expo-audio+58.0.12.patch` repairs four faults in the Android code of expo-audio 58.0.12. All
were found by running the app or its player, and none is fixed in 59.0.4.

1. **The app closed.** The media session was not told when the playlist changed. As soon as a song
   played whose number lay beyond the end of the playlist it knew, Media3 threw "Invalid PlayerInfo
   update". The cause is one line in `MetadataInjectingPlayer.kt`: `Player.Listener by listener` forwards
   nothing, because Kotlin does not delegate the default methods of a Java interface. The patch forwards
   each event by hand.
2. **Too many notifications.** One change of the song posted about ten. Android accepts five per second
   and drops the rest, so after quick skipping the lock screen could stay on a song before. On a slow
   phone, the notifications alone kept the app busy. The patch in `AudioControlsService.kt` posts at most
   one every 400 milliseconds.
3. **Music during a call.** Android reported a call to the JavaScript thread, because that thread had asked
   for the AudioManager first. While JavaScript was busy, the music played on and the phone rang. A song
   that was still loading was not paused at all. The patch in `AudioModule.kt` has calls reported to the
   main thread and also pauses a song that is loading.
4. **Jumps that miss.** An MP3 file with a variable bit rate has a table with 100 places for jumps. Media3
   trusts it, although it is so coarse that a jump can end two seconds beside its target. From then on
   the reported position is wrong by as much, so lyrics would light up at the wrong time. The patch in
   `ExactMp3Seeking.kt` hides the table. Media3 then counts the frames up to the target, which is exact.
   Files with a constant bit rate never had the problem.

`npm install` applies the patch with patch-package. expo-audio normally comes as a finished library, so
`expo.autolinking.android.buildFromSource` in `package.json` makes the build compile it from the source.

The patch is made for exactly this version, so `package.json` names it without a `~`. When you upgrade
expo-audio, look first whether the four faults are still there. If they are gone, delete the patch, the
`buildFromSource` entry and `tests/logic/patches.test.ts`.

### Interruptions

| What happens | What Android does |
| --- | --- |
| Phone call, voice message, navigation prompt with exclusive focus | Pauses, then resumes |
| Another app starts playing | Pauses and stays paused |
| Notification sound | The system turns the music down for a moment. Android 7 pauses it instead |
| Headphones unplugged, Bluetooth gone | Pauses |

## Library

### Where songs come from

| Source | Access | On iOS |
| --- | --- | --- |
| A folder | Android's folder picker; lasting access to that folder, no permission needed | Its songs are copied into the app |
| This device | Media library; permission "Music and audio". Leaves out ringtones, recordings and anything shorter than 30 seconds | Not available |
| Single files | Copied into the app, on both systems | The same |

### How an import works

1. **List.** Every file is in the library at once, named after its file, and can be played.
2. **Read tags.** Three files at a time. Each result is saved at once, so an import that was
   interrupted goes on at the next start.

A song has two identities. Its **place** is the path, written the same way whether the folder picker or
the media library found it, so a file found twice is one song. Its **content** is its size and four
samples of its bytes:

- Same content as a song whose file is gone: the file was moved or renamed. The song keeps its
  playlists, likes, edits and play count.
- Same content as a song that is still there: a second copy. It is set aside under "Duplicates".

A song whose file disappears is not deleted. It counts as missing and comes back with the file.

### What happens to files

Nothing, with one exception: "Delete file" deletes it after a dialog that names it. Edited titles and
covers are stored in the database, not in the file. "Remove from library" keeps the file and stops
scans from bringing the song back.

## Lyrics

`library.getLyrics(id)` answers with lines that have times, with lines that have none, or with null.

1. **Find.** `LyricsFinder` opens a music file when its lyrics are shown for the first time. Imports do not
   read lyrics, so they stay fast, and a library from before this feature needs no new scan. What was
   found stays in memory for the last 100 songs. A new import or scan empties that memory.
2. **Read.** `readLyrics` in `audioFile.ts` looks at every tag that can hold lyrics: `SYLT`, `USLT` and
   `TXXX` in MP3, `LYRICS` and its relatives in FLAC, OGG and Opus, `©lyr` in M4A, and APEv2. Lines with
   times win over lines without. Unless there are lines with times, `song.lrc` next to `song.mp3` is read too,
   and wins if it has them. Without times, it only counts if the song has no lyrics itself.
   It is read each time, because it is small and may be edited.
3. **Understand.** `lyrics.ts` turns the text into lines: several times before one line, `[offset:]`, times of
   single words, translations with the same time. Fewer than two lines with times count as plain text.
4. **Show.** `useActiveLine` finds the current line by binary search when the player reports its position,
   twice a second. In between, a timer brings up the next line on time. Only the two lines that change
   are drawn again, and one movement of the list brings the new one to the middle. The progress bars on
   the screens underneath rest until they can be seen again (`usePosition`).

music-metadata offers finished lyrics as well (`common.lyrics`), but those of version 13.7 ignore
`[offset:]` and `TXXX`, and leave the times of `SYLT` frames that count MPEG frames as they are. So the app
takes the raw tags, which are right in every encoding.

A `.lrc` file is found next to songs from a folder or from the media library. Songs that were copied into
the app, which on iOS means all of them, have only what is in their tags.

## Database

SQLite through expo-sqlite, opened in `src/db/expoDatabase.ts`.

| Table | Content |
| --- | --- |
| `sources` | Folders, the media library, the app's own copies |
| `tracks` | One row per song: tags from the file, edits next to them, status, play count |
| `track_files` | How to open a song. A song without a row here is missing |
| `playlists`, `playlist_tracks` | Playlists in order; "Liked Songs" is one of them |
| `play_history` | Every play that counted: 30 seconds, or half of a shorter song |
| `settings` | Sort order, saved queue and position |

To change a table, append a step to `MIGRATIONS` in `src/db/schema.ts`. Never edit one that was
released.

## Errors

A release build of React Native closes on any error that nobody caught, and the music with it. So a
button that fails shows a message instead (`surviveErrors` in `src/services.ts`), and the player goes on
when it cannot save, for example because the storage is full.

## Android manifest

| Permission | Why |
| --- | --- |
| `READ_MEDIA_AUDIO` (13+), `READ`/`WRITE_EXTERNAL_STORAGE` (up to 12) | "Scan this device" only |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | Music while the app is in the background |
| `WAKE_LOCK` | Music while the screen is off; comes with Media3 |
| `MODIFY_AUDIO_SETTINGS`, `VIBRATE` | expo-audio; the tick while dragging a song |

`plugins/withOfflineRelease.js` removes `INTERNET` from release builds. Debug builds need it for the
connection to Metro.

`plugins/withDarkTheme.js` makes the parts that Android draws itself look like the app. Without it, the bar
with the back button is white on phones that use the light theme, and dialogs are grey and teal.

The `android` and `ios` folders are generated by `npx expo prebuild` and not kept. Change
`app.config.ts` or a plugin, never the generated files.

## Tests

| Project | What runs for real | What is replaced |
| --- | --- | --- |
| `logic` | Rules, importer, SQLite (Node's), audio files made with ffmpeg | The player, by a simulation of expo-audio |
| `android`, `ios` | The whole app with all screens | The same, plus file picker and permissions |

`tests/support/fakeAudio.ts` simulates expo-audio as its source describes it for each system: late
events, slow loading, broken files, lost audio focus, sleep. It records which second of which song was
heard, so a test can state what came out of the speaker.

Random tests try thousands of sequences of actions. A failure prints its seed; `SEED=7 npm test` tries
other sequences.
