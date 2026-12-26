import { DarkTheme } from 'expo-router';

/** Dark only: warm black, like the inside of a record crate, with one amber accent. */
export const colors = {
  background: '#141210',
  surface: '#1F1C1A',
  raised: '#2B2724',
  line: '#38332E',
  text: '#F4F0EA',
  muted: '#A89F95',
  faded: '#7D756C',
  accent: '#F2A65A',
  onAccent: '#24170B',
  danger: '#F2857A',
  scrim: 'rgba(8, 6, 5, 0.7)',
  ripple: 'rgba(244, 240, 234, 0.12)',
};

/** Backgrounds for songs without a cover, picked by album or artist. */
export const sleeves = ['#5C3A2E', '#4A4632', '#2F4A47', '#4B3A52', '#5A4324', '#39424F'];

/** The smallest size at which a control is easy to hit. */
export const TOUCH = 48;

export const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    border: colors.line,
    notification: colors.accent,
  },
};
