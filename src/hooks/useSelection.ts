import { useCallback, useState } from 'react';

import { useBackHandler } from './useBackHandler';

export type Selection = {
  ids: ReadonlySet<number>;
  isActive: boolean;
  toggle: (id: number) => void;
  set: (ids: Iterable<number>) => void;
  clear: () => void;
};

const NOTHING: ReadonlySet<number> = new Set();

/** Several songs picked by long press. The back button ends it before it leaves the screen. */
export function useSelection(): Selection {
  const [ids, setIds] = useState(NOTHING);
  const isActive = ids.size > 0;

  const toggle = useCallback((id: number) => {
    setIds((before) => {
      const after = new Set(before);
      if (!after.delete(id)) after.add(id);
      return after;
    });
  }, []);
  const set = useCallback((next: Iterable<number>) => setIds(new Set(next)), []);
  const clear = useCallback(() => setIds(NOTHING), []);
  useBackHandler(isActive, clear);

  return { ids, isActive, toggle, set, clear };
}
