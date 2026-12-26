import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useActiveLine } from '@/hooks/useActiveLine';
import type { LyricLine } from '@/library/lyrics';
import { player } from '@/services';
import { usePlayer } from '@/stores/playerStore';
import { colors, TOUCH } from '@/theme/theme';

import { Button } from './Button';
import { Text } from './Text';

/** The list opens with so many lines above the current one. */
const LINES_ABOVE = 3;
/** After this many milliseconds without a touch, the list goes back to the music. */
const RETURN_AFTER = 5000;

/** What moves the list: the music, a finger, or nothing since the finger has left it. */
type Mover = 'music' | 'finger' | 'nothing';

type Lines = FlashListRef<LyricLine | null>;

/** Moves the list until a line is in the middle. */
function bringToMiddle(list: Lines, index: number) {
  const { startIndex, endIndex } = list.computeVisibleIndices();
  if (index < startIndex || index > endIndex) {
    // The list has to measure lines that it has not shown yet, which takes it several rounds.
    void list.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    return;
  }
  // Nearly always, the line is in view already, and one movement is all it takes.
  const { y, height } = list.getLayout(index)!;
  const above = (list.getWindowSize().height - height) / 2;
  list.scrollToOffset({ offset: list.getFirstItemOffset() + y - above, animated: true });
}

/** Lyrics that move with the music. A tap on a line jumps to it. */
export function SyncedLyrics({ lines }: { lines: LyricLine[] }) {
  const { height } = useWindowDimensions();
  const active = useActiveLine(lines);
  const [first] = useState(Math.max(active - LINES_ABOVE, 0));
  const list = useRef<Lines>(null);
  const [mover, setMover] = useState<Mover>('music');
  const isPlaying = usePlayer((state) => state.playing);
  /** The line that the list was last moved to, or null since a finger has moved it. */
  const shown = useRef<number | null>(active);

  useEffect(() => {
    if (mover !== 'music' || shown.current === active) return;
    shown.current = active;
    const index = Math.max(active, 0);
    if (list.current?.getLayout(index)) bringToMiddle(list.current, index);
  }, [active, mover]);

  useEffect(() => {
    // While the music is paused, there is time to read, and the list stays where it is.
    if (mover !== 'nothing' || !isPlaying) return;
    const timer = setTimeout(() => setMover('music'), RETURN_AFTER);
    return () => clearTimeout(timer);
  }, [mover, isPlaying]);

  const jumpTo = (line: LyricLine) => {
    player.seekTo(line.time);
    setMover('music');
  };

  return (
    <View style={styles.fill}>
      <FlashList
        ref={list}
        // The empty item is room to bring the last lines to the middle as well. Padding would not count.
        data={[...lines, null]}
        extraData={active}
        keyExtractor={(_, index) => String(index)}
        getItemType={(line) => (line ? 'line' : 'room')}
        initialScrollIndex={first > 0 ? first : undefined}
        renderItem={({ item, index }) =>
          item ? (
            <Line line={item} isActive={index === active} onPress={jumpTo} />
          ) : (
            <View style={{ height: height / 3 }} />
          )
        }
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => {
          shown.current = null;
          setMover('finger');
        }}
        onScrollEndDrag={() => setMover('nothing')}
        contentContainerStyle={styles.list}
      />
      {mover !== 'music' && (
        <Button
          label="Back to current line"
          icon="vertical-align-center"
          onPress={() => setMover('music')}
          style={styles.back}
        />
      )}
    </View>
  );
}

const FADE = { transitionProperty: 'color', transitionDuration: '200ms' } as const;

type LineProps = { line: LyricLine; isActive: boolean; onPress: (line: LyricLine) => void };

const Line = memo(function Line({ line, isActive, onPress }: LineProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isActive }}
      accessibilityHint="Jumps to this line"
      android_ripple={{ color: colors.ripple }}
      onPress={() => onPress(line)}
      style={styles.line}>
      <Animated.Text style={[styles.words, FADE, isActive && styles.active]}>{line.text}</Animated.Text>
    </Pressable>
  );
});

/** Lyrics without times: just text to read. */
export function PlainLyrics({ lines }: { lines: string[] }) {
  return (
    <FlashList
      data={lines}
      keyExtractor={(_, index) => String(index)}
      renderItem={({ item }) => <Text style={styles.plain}>{item}</Text>}
      contentContainerStyle={styles.list}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingVertical: 16 },
  line: { minHeight: TOUCH, paddingHorizontal: 24, paddingVertical: 8, justifyContent: 'center' },
  words: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    color: colors.faded,
  },
  active: { color: colors.text },
  back: { position: 'absolute', bottom: 12, alignSelf: 'center', elevation: 6 },
  plain: { fontSize: 18, lineHeight: 30, paddingHorizontal: 24 },
});
