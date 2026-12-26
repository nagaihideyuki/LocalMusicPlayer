import type { ExpoConfig } from 'expo/config';

/**
 * Change these two before the first store release. The application ID can never change afterwards.
 */
const APP_NAME = 'Crate';
const APP_ID = 'app.crate.player';

const config: ExpoConfig = {
  name: APP_NAME,
  slug: 'crate',
  scheme: 'crate',
  version: '1.1.0',
  orientation: 'portrait',
  platforms: ['android', 'ios'],
  icon: './assets/images/icon.png',
  // The app is dark only, so the system must not flash a light window behind it.
  userInterfaceStyle: 'dark',
  backgroundColor: '#141210',
  android: {
    package: APP_ID,
    versionCode: 2,
    adaptiveIcon: {
      backgroundColor: '#F2A65A',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Libraries ask for these. A music player has no use for them.
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
    ],
  },
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: true,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  plugins: [
    ['expo-router', { sitemap: false }],
    [
      'expo-splash-screen',
      {
        backgroundColor: '#141210',
        image: './assets/images/splash-icon.png',
        imageWidth: 144,
      },
    ],
    // Registers the media playback foreground service (Android) and the audio background mode (iOS).
    [
      'expo-audio',
      { enableBackgroundPlayback: true, recordAudioAndroid: false, microphonePermission: false },
    ],
    [
      'expo-media-library',
      {
        granularPermissions: ['audio'],
        photosPermission: false,
        savePhotosPermission: false,
        isAccessMediaLocationEnabled: false,
      },
    ],
    'expo-sqlite',
    'expo-image',
    ['./plugins/withDarkTheme', { accent: '#F2A65A', dialog: '#2B2724' }],
    './plugins/withOfflineRelease',
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
