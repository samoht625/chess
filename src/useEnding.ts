import { useEffect, useState } from 'react';
import { type Ending, endedByMove, GLIDE_MS, HOLD_MS, REDUCED_HOLD_MS } from './lib/ending.ts';
import { feel } from './lib/haptics.ts';
import { play } from './lib/sound.ts';
import { REDUCED_MOTION } from './useMedia.ts';

/** `landing`: the last move is still sliding. `settled`: the kings are marked. `result`: the card may show. */
export type Stage = 'playing' | 'landing' | 'settled' | 'result';

/** Paces the end of a game, so the final position is seen before the result. */
export function useEnding(ending: Ending | null): Stage {
  const [stage, setStage] = useState<Stage>('playing');
  useEffect(() => {
    if (!ending) return;
    const reduced = window.matchMedia(REDUCED_MOTION).matches;
    const glide = endedByMove(ending.reason) && !reduced ? GLIDE_MS : 0;
    setStage('landing');
    const settle = setTimeout(() => {
      setStage('settled');
      play(ending.outcome);
      feel.end(ending.outcome);
    }, glide);
    const reveal = setTimeout(() => setStage('result'), glide + (reduced ? REDUCED_HOLD_MS : HOLD_MS));
    return () => {
      clearTimeout(settle);
      clearTimeout(reveal);
    };
  }, [ending]);
  return stage;
}
