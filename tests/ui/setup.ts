/**
 * Replaces the parts of a phone that Jest does not have. `tests/ui/phone.ts` provides them.
 *
 * Everything else is the real app, from the database up to the screens.
 */

// Tests start the app several times, which the testing library would otherwise refuse.
process.env.RNTL_SKIP_AUTO_CLEANUP = 'true';

require('@shopify/flash-list/jestSetup');

const phone = () => (globalThis as unknown as { phone: import('./phone').Phone }).phone;

jest.mock('expo-audio', () => ({
  createAudioPlaylist: (options: never) => phone().audio.createPlaylist(options),
  setAudioModeAsync: async () => {},
}));
jest.mock('@/db/expoDatabase', () => ({
  ExpoDatabase: function ExpoDatabase() {
    return phone().openDatabase();
  },
}));
jest.mock('@/library/devicePlatform', () => phone().files);
jest.mock(
  '@/library/mediaLibrary',
  () => phone().mediaLibrary || jest.requireActual('@/library/mediaLibrary')
);
jest.mock('@/library/appStorage', () => ({ resolveUri: (uri: string) => phone().resolveUri(uri) }));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true, null] }));
// Dragging needs real gestures. Without them the list still shows its songs and their buttons.
jest.mock('react-native-reorderable-list', () => ({
  __esModule: true,
  default: require('react-native').FlatList,
  useReorderableDrag: () => () => {},
}));
