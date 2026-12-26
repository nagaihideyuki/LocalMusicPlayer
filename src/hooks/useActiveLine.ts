import { useEffect, useState } from 'react';

import { findLine, type LyricLine } from '@/library/lyrics';
import { usePlayer, type PlayerState } from '@/stores/playerStore';

/**
 * Lines light up this much early, in seconds. The eye needs a moment to get there, and after a jump to
 * a line the player can stand a millisecond before it.
 */
const LEAD = 0.1;
/** Keeps the timer below behind the player, whose next report would otherwise take the line back. */
const MARGIN = 0.05;

/**
 * Index of the line that is sung now, or -1 before the first one.
 *
 * Renders only when the line changes. The player reports its position twice a second, which would be too
 * rough for lyrics, so a timer brings up the next line on time.
 */
export function useActiveLine(lines: readonly LyricLine[]): number {
  const [active, setActive] = useState(() => findLine(lines, usePlayer.getState().position + LEAD));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = ({ position, playing }: PlayerState) => {
      clearTimeout(timer);
      const index = findLine(lines, position + LEAD);
      setActive(index);
      const next = lines[index + 1];
      if (!playing || !next) return;
      timer = setTimeout(() => setActive(index + 1), (next.time - LEAD + MARGIN - position) * 1000);
    };

    follow(usePlayer.getState());
    const unsubscribe = usePlayer.subscribe((state, before) => {
      if (state.position !== before.position || state.playing !== before.playing) follow(state);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [lines]);

  return active;
}
