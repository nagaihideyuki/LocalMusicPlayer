import { BottomTabBar, Tabs } from 'expo-router/js-tabs';
import { StyleSheet } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { MiniPlayer } from '@/components/MiniPlayer';
import { colors } from '@/theme/theme';

const tab = (title: string, icon: IconName) => ({
  title,
  // Without it, a screen reader would try to read the icon as well.
  tabBarAccessibilityLabel: title,
  tabBarIcon: function TabIcon({ focused }: { focused: boolean }) {
    return <Icon name={icon} color={focused ? colors.accent : colors.muted} />;
  },
});

const SONGS = tab('Songs', 'library-music');
const PLAYLISTS = tab('Playlists', 'queue-music');
const IMPORT = tab('Add music', 'create-new-folder');

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => (
        <>
          <MiniPlayer />
          <BottomTabBar {...props} />
        </>
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarStyle: styles.bar,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
      }}>
      <Tabs.Screen name="index" options={SONGS} />
      <Tabs.Screen name="playlists" options={PLAYLISTS} />
      <Tabs.Screen name="import" options={IMPORT} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  scene: { backgroundColor: colors.background },
  bar: { backgroundColor: colors.surface, borderTopWidth: 0 },
});
