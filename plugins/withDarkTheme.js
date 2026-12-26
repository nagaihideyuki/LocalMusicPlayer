const {
  AndroidConfig,
  CodeGenerator,
  withAndroidStyles,
  withMainApplication,
} = require('expo/config-plugins');

const NIGHT_MODE = `    androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(
      androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES
    )`;

/**
 * Makes the parts that Android draws itself look like the app.
 *
 * The navigation bar: React Native colours it while the first screen is created, and
 * `userInterfaceStyle: 'dark'` switches to dark mode only after that. On a phone in light mode the bar
 * with the three buttons would stay light below a dark app. So the app is dark before any screen
 * exists, and from Android 10 on, the system does not lay a veil over the app's own background behind
 * the buttons.
 *
 * Dialogs, text cursors and selections: they get the colours of the app instead of grey and teal.
 */
module.exports = function withDarkTheme(config, { accent, dialog }) {
  config = withMainApplication(config, (mod) => {
    const { contents } = CodeGenerator.mergeContents({
      tag: 'dark-from-the-start',
      src: mod.modResults.contents,
      newSrc: NIGHT_MODE,
      anchor: /super\.onCreate\(\)/,
      offset: 1,
      comment: '//',
    });
    mod.modResults.contents = contents;
    return mod;
  });
  return withAndroidStyles(config, (mod) => {
    const items = [
      { name: 'android:enforceNavigationBarContrast', targetApi: '29', value: 'false' },
      { name: 'colorAccent', value: accent },
      { name: 'colorBackgroundFloating', value: dialog },
    ];
    for (const item of items) {
      mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
        add: true,
        parent: AndroidConfig.Styles.getAppThemeGroup(),
        ...item,
      });
    }
    return mod;
  });
};
