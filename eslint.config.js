const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*'] },
  {
    // Most device calls are asynchronous. A forgotten `await` hides failures and mixes up the order.
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: __dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    // These tests start the whole app anew each time, which `import` cannot do.
    files: ['tests/ui/*.ts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
