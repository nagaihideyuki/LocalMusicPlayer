import { Stack } from 'expo-router';

import { colors } from '@/theme/theme';

/** "Playlists" stays underneath, also when a playlist is opened from elsewhere. */
export const unstable_settings = { anchor: 'index' };

export default function PlaylistsLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
    />
  );
}
