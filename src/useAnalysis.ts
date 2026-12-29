import { useCallback, useRef, useState } from 'react';
import { createEngine } from './engine/browser.ts';
import type { Engine } from './engine/engine.ts';
import type { GameRecord, Review } from './lib/types.ts';
import { analyzeGame } from './review/analyze.ts';

export interface Analysis {
  id: string;
  progress: number;
  failed: boolean;
}

/** Runs one post-game analysis at a time, apart from any screen, so it carries on from the result into the review. */
export function useAnalysis(engine: Engine, onReviewed: (id: string, review: Review) => void) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const running = useRef<{ id: string; cancelled: boolean } | null>(null);

  const cancel = useCallback(() => {
    if (!running.current) return;
    running.current.cancelled = true;
    running.current = null;
    engine.stop();
  }, [engine]);

  const analyze = useCallback(
    (record: GameRecord) => {
      if (running.current?.id === record.id) return;
      cancel();
      const run = { id: record.id, cancelled: false };
      running.current = run;
      setAnalysis({ id: record.id, progress: 0, failed: false });
      // A second worker halves the wait and is released as soon as the analysis ends.
      const helper = (navigator.hardwareConcurrency ?? 2) > 2 ? createEngine() : null;
      analyzeGame(
        record,
        helper ? [engine, helper] : [engine],
        (progress) => !run.cancelled && setAnalysis({ id: record.id, progress, failed: false }),
        () => run.cancelled,
      )
        .then((review) => {
          if (!run.cancelled && review) onReviewed(record.id, review);
        })
        .catch((error) => {
          if (run.cancelled) return;
          console.error('Analysis failed', error);
          setAnalysis({ id: record.id, progress: 0, failed: true });
        })
        .finally(() => {
          helper?.dispose();
          if (running.current === run) running.current = null;
        });
    },
    [engine, onReviewed, cancel],
  );

  return { analysis, analyze, cancel };
}
