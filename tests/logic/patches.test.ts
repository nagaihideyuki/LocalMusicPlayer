import fs from 'node:fs';

import app from '../../package.json';

const FOLDER = 'node_modules/expo-audio/android/src/main/java/expo/modules/audio';

const source = (file: string) => fs.readFileSync(`${FOLDER}/${file}.kt`, 'utf8');

/** `npm install` applies the patch in `patches/`. docs/ARCHITECTURE.md explains what it repairs. */
describe('expo-audio is repaired for Android', () => {
  it('tells the lock screen that the playlist has changed', () => {
    // Without this, Android closes the app when a song is played that was added later.
    expect(source('service/MetadataInjectingPlayer')).toContain('override fun onTimelineChanged(');
  });

  it('does not post more notifications than Android accepts', () => {
    // Without this, the lock screen can show the wrong song after quick skipping.
    expect(source('service/AudioControlsService')).toContain('NOTIFICATION_INTERVAL_MS');
  });

  it('pauses for a call, even if JavaScript is busy or the song is loading', () => {
    const module = source('AudioModule');
    expect(module).toContain('(audioFocusChangeListener, Handler(Looper.getMainLooper()))');
    const [, onLoss] = module.split('AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ->');
    expect(onLoss!.split('playable.pause()')[0]).toContain('playable.hasActivePlaybackIntent()');
  });

  it('jumps to the exact place in MP3 files with a variable bit rate', () => {
    // Without this, a tap on a line of the lyrics can end up two seconds away from it.
    expect(source('AudioPlaylist')).toContain('ExactSeekingExtractorsFactory()');
    expect(source('ExactMp3Seeking')).toContain('Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING');
  });

  it('is compiled from the repaired source', () => {
    // Otherwise the build takes the finished library that comes with the package.
    expect(app.expo.autolinking.android.buildFromSource).toContain('expo-audio');
  });
});
