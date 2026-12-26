import { useFonts } from 'expo-font';
import { Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { EmptyState } from '@/components/EmptyState';
import { iconFont } from '@/components/Icon';
import { ToastHost } from '@/components/ToastHost';
import { startApp } from '@/services';
import { colors, navigationTheme } from '@/theme/theme';
import { describeError } from '@/utils/format';

SplashScreen.preventAutoHideAsync().catch(() => {});

/** Returns what went wrong, or null. */
function tryToStart(): string | null {
  try {
    startApp();
    return null;
  } catch (error) {
    console.error(error);
    return describeError(error);
  }
}

const FROM_BELOW = { animation: 'slide_from_bottom', gestureDirection: 'vertical' } as const;

export default function RootLayout() {
  const [hasFonts, fontError] = useFonts(iconFont);
  const [problem, setProblem] = useState(tryToStart);
  const isReady = hasFonts || fontError !== null;

  useEffect(() => {
    if (isReady) SplashScreen.hideAsync().catch(() => {});
  }, [isReady]);

  if (!isReady) return null;
  if (problem !== null) {
    return (
      <Failure title="Your library could not be opened" message={problem} onRetry={() => setProblem(tryToStart())} />
    );
  }
  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: styles.root }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="player" dangerouslySingular options={FROM_BELOW} />
          <Stack.Screen name="queue" dangerouslySingular options={FROM_BELOW} />
          <Stack.Screen name="lyrics" dangerouslySingular options={FROM_BELOW} />
        </Stack>
        <ToastHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/** Shown when a screen crashes. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <Failure title="Something went wrong" message={error.message} onRetry={retry} />;
}

function Failure({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <View style={[styles.root, styles.failure]}>
      <StatusBar style="light" />
      <EmptyState
        icon="error-outline"
        title={title}
        message={message}
        action={{ label: 'Try again', onPress: onRetry }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  failure: { justifyContent: 'center' },
});
