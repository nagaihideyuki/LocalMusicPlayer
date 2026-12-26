import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { BackHandler } from 'react-native';

/** While active, Android's back button ends a mode of the screen instead of leaving the screen. */
export function useBackHandler(isActive: boolean, onBack: () => void) {
  useFocusEffect(
    useCallback(() => {
      if (!isActive) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => subscription.remove();
    }, [isActive, onBack])
  );
}
