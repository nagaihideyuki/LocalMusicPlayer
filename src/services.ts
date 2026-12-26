import { AppState } from 'react-native';

import { ExpoAudioEngine } from '@/audio/ExpoAudioEngine';
import { PlayerController } from '@/audio/PlayerController';
import { ExpoDatabase } from '@/db/expoDatabase';
import { migrate } from '@/db/schema';
import { resolveUri } from '@/library/appStorage';
import { devicePlatform } from '@/library/devicePlatform';
import { LibraryController } from '@/library/LibraryController';
import { showToast } from '@/stores/toastStore';
import { describeError } from '@/utils/format';

/**
 * The two objects behind every button. They live here and not in a component, because on Android the
 * music goes on after the activity with all its components is gone.
 *
 * `startApp` sets them before the first screen is rendered.
 */
export let library: LibraryController;
export let player: PlayerController;

/** Opens the library and restores the last queue. Safe to call again. Throws if that is impossible. */
export function startApp() {
  if (player) return;
  const db = new ExpoDatabase('crate.db');
  migrate(db);

  const startedLibrary = new LibraryController(db, devicePlatform);
  startedLibrary.load();
  const startedPlayer = new PlayerController(
    new ExpoAudioEngine(),
    {
      getTrack: (id) => startedLibrary.getTrack(id),
      resolveUri,
      recordPlay: (id) => startedLibrary.recordPlay(id),
    },
    db
  );
  startedPlayer.onProblem = showToast;
  startedLibrary.onTracksChanged = () => startedPlayer.refresh();
  startedLibrary.onTrackMerged = (from, to) => startedPlayer.replaceTrack(from, to);
  startedPlayer.restore();
  AppState.addEventListener('change', (state) => startedPlayer.setVisible(state === 'active'));

  surviveErrors();

  library = startedLibrary;
  player = startedPlayer;
  library.resumeImport().catch((error) => console.warn('The import could not be resumed.', error));
}

/**
 * A release build closes on any error that nobody caught, and the music with it. A button that fails,
 * for example because the storage is full, now says so instead. The library stays sound, as every
 * change to it is saved completely or not at all.
 */
function surviveErrors() {
  const report = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error: unknown, isFatal) => {
    if (isFatal) showToast(`That did not work. ${describeError(error)}`);
    report(error, false);
  });
}
