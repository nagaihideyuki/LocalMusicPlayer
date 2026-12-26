import { useEffect, useState } from 'react';

import type { Lyrics } from '@/library/lyrics';
import { library } from '@/services';

/** The lyrics of a song. Undefined while they are read, null if there are none. */
export function useLyrics(trackId: number): Lyrics | null | undefined {
  const [found, setFound] = useState<{ trackId: number; lyrics: Lyrics | null }>();

  useEffect(() => {
    // The answer for a song that was skipped in the meantime must not show under the next one.
    let isWanted = true;
    const show = (lyrics: Lyrics | null) => {
      if (isWanted) setFound({ trackId, lyrics });
    };
    library.getLyrics(trackId).then(show, () => show(null));
    return () => {
      isWanted = false;
    };
  }, [trackId]);

  return found?.trackId === trackId ? found.lyrics : undefined;
}
