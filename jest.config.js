/** Packages that ship untranspiled or ESM-only code and so have to go through Babel. */
const TRANSPILE = [
  '(jest-)?react-native',
  '@react-native(-community)?',
  '@react-native/.*',
  'expo(nent)?',
  '@expo(nent)?/.*',
  '@expo-google-fonts/.*',
  '@shopify/flash-list',
  'standard-navigation',
  'music-metadata',
  'strtok3',
  'token-types',
  'media-typer',
  'win-guid',
  '@borewit/.*',
  '@tokenizer/.*',
  'fast-check',
  'pure-rand',
];

const BABEL = {
  presets: ['babel-preset-expo'],
  // The app leaves `import()` to Metro, which Jest does not use.
  plugins: ['@babel/plugin-transform-dynamic-import'],
};

const shared = {
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transformIgnorePatterns: [`/node_modules/(?!(.*/)?(${TRANSPILE.join('|')}))`],
};

const SCRIPTS = '\\.[jt]sx?$';

/** Tests that start the whole app the way it runs on one of the two systems. */
function app(platform, testMatch) {
  // What Expo's own setup does with scripts, to which the same plugin is added.
  const [babelJest, options] = require(`jest-expo/${platform}/jest-preset`).transform[SCRIPTS];
  return {
    ...shared,
    displayName: platform,
    preset: `jest-expo/${platform}`,
    resolver: 'react-native-reanimated/jest/resolver',
    testMatch,
    setupFiles: ['<rootDir>/tests/ui/setup.ts'],
    transform: { [SCRIPTS]: [babelJest, { ...options, plugins: BABEL.plugins }] },
  };
}

module.exports = {
  // On a fresh checkout, the first test of each file waits until the whole app is compiled.
  testTimeout: 120_000,
  projects: [
    {
      ...shared,
      displayName: 'logic',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/tests/logic/**/*.test.ts'],
      transform: { [SCRIPTS]: ['babel-jest', BABEL] },
    },
    app('android', ['<rootDir>/tests/ui/!(ios).test.tsx']),
    app('ios', ['<rootDir>/tests/ui/ios.test.tsx']),
  ],
};
