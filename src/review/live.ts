import type { PvLine, SearchRequest, SearchResult } from '../engine/engine.ts';
import type { Color, Score } from '../lib/types.ts';
import { CACHE, LIVE_DEBOUNCE_MS, LIVE_DEPTH, LIVE_MS, LIVE_MULTIPV, TRY_DEPTH, UPDATE_MS, VERDICT_DEPTH, VERDICT_MS } from './config.ts';
import { finalScore, userScore } from './score.ts';

export interface Searcher {
  search(request: SearchRequest): Promise<SearchResult>;
}

export interface Position {
  fen: string;
  /** UCI moves from the start of the game. */
  path: string[];
}

export interface LiveLine {
  /** From Tido's side. */
  score: Score;
  pv: string[];
}

export interface Live {
  depth: number;
  /** Best first. */
  lines: LiveLine[];
  /** The same lines in the order to show them: steady while the search runs, sorted when it ends. */
  rows: LiveLine[];
  /** Deep enough, or late enough, for a verdict. */
  ready: boolean;
  done: boolean;
}

interface Entry extends Live {
  width: number;
}

interface Job {
  key: string;
  position: Position;
  width: number;
  abort: AbortController;
  latest: PvLine[];
  order: string[];
  shownAt: number;
  late: boolean;
  timers: ReturnType<typeof setTimeout>[];
  flush: ReturnType<typeof setTimeout> | null;
  waiters: { resolve: (live: Live) => void; reject: (error: Error) => void }[];
}

/** How long past its limit a search may take before the engine counts as stopped. */
const GIVE_UP_MS = 6000;

/** Positions are the same for the engine whatever the move counters say. */
export const keyOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Keeps rows where they were while a search runs. New moves fill the places of those that dropped out. */
export function steady(order: string[], lines: LiveLine[]): LiveLine[] {
  const byMove = new Map(lines.map((line) => [line.pv[0], line]));
  const fresh = lines.filter((line) => !order.includes(line.pv[0]));
  const rows: LiveLine[] = [];
  for (const move of order) {
    const row = byMove.get(move) ?? fresh.shift();
    if (row) rows.push(row);
  }
  return [...rows, ...fresh].slice(0, lines.length);
}

/**
 * Sits between the engine and the review. One search at a time, the latest wins,
 * results are cached by position and reach the screen at a gentle pace.
 */
export class LiveSearch {
  private engine: Searcher;
  private user: Color;
  private ms: number;
  private cache = new Map<string, Entry>();
  /** Finished results, which a search in progress does not displace. */
  private settled = new Map<string, Entry>();
  private job: Job | null = null;
  private pending: { key: string; timer: ReturnType<typeof setTimeout> } | null = null;
  private wanted: Position | null = null;
  private paused = false;
  private listeners = new Set<() => void>();
  private version = 0;
  failed = false;

  constructor(engine: Searcher, user: Color, ms = LIVE_MS) {
    this.engine = engine;
    this.user = user;
    this.ms = ms;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.version;

  private emit() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  get(fen: string): Live | undefined {
    return this.cache.get(keyOf(fen));
  }

  /** The finished result for a position, if there is one. */
  finished(fen: string): Live | undefined {
    return this.settled.get(keyOf(fen));
  }

  /** Whether a search is running or about to. */
  get busy() {
    return this.job !== null || this.pending !== null;
  }

  private store(key: string, entry: Entry) {
    for (const map of entry.done ? [this.cache, this.settled] : [this.cache]) {
      map.delete(key);
      map.set(key, entry);
      if (map.size > CACHE) map.delete(map.keys().next().value!);
    }
  }

  private covers(key: string, width: number) {
    const entry = this.settled.get(key);
    return Boolean(entry && entry.width >= width);
  }

  /** Search this position for the screen, or stop with null. */
  watch(position: Position | null, debounce = LIVE_DEBOUNCE_MS) {
    this.wanted = position;
    if (!position) return this.halt();
    const key = keyOf(position.fen);
    if (this.job?.key === key && this.job.width >= LIVE_MULTIPV) return;
    if (this.pending?.key === key) return;
    this.halt();
    if (this.paused || this.failed) return;
    if (this.settleFinal(position) || this.covers(key, LIVE_MULTIPV)) return;
    const start = () => {
      this.pending = null;
      this.start(position, LIVE_MULTIPV, LIVE_DEPTH, this.ms);
    };
    if (debounce <= 0) start();
    else this.pending = { key, timer: setTimeout(start, debounce) };
  }

  /** One quick look at a position, to judge a try. */
  check(position: Position): Promise<Live> {
    const key = keyOf(position.fen);
    this.wanted = null;
    this.halt();
    if (this.settleFinal(position) || this.covers(key, 1)) return Promise.resolve(this.settled.get(key)!);
    const job = this.start(position, 1, TRY_DEPTH, VERDICT_MS);
    return new Promise((resolve, reject) => job.waiters.push({ resolve, reject }));
  }

  /** The best line from a position, as soon as it is deep enough to trust. */
  async best(position: Position): Promise<string | null> {
    const known = this.get(position.fen);
    if (known?.ready && known.lines[0]) return known.lines[0].pv[0];
    const live = await this.check(position);
    return live.lines[0]?.pv[0] ?? null;
  }

  retry() {
    this.failed = false;
    this.emit();
    if (this.wanted) this.watch(this.wanted, 0);
  }

  /** Stops while the page is hidden and picks up again when it returns. */
  pause(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) this.halt();
    else if (this.wanted) this.watch(this.wanted);
  }

  dispose() {
    this.wanted = null;
    this.halt();
    this.listeners.clear();
  }

  private settleFinal({ fen }: Position): boolean {
    const score = finalScore(fen, this.user);
    if (!score) return false;
    const key = keyOf(fen);
    if (!this.cache.has(key)) this.store(key, { depth: 0, lines: [{ score, pv: [] }], rows: [], ready: true, done: true, width: LIVE_MULTIPV });
    return true;
  }

  private halt() {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = null;
    const { job } = this;
    if (!job) return;
    this.end(job);
    job.abort.abort();
    for (const waiter of job.waiters) waiter.reject(new Error('cancelled'));
  }

  private end(job: Job) {
    for (const timer of job.timers) clearTimeout(timer);
    if (job.flush) clearTimeout(job.flush);
    if (this.job === job) this.job = null;
  }

  private convert(job: Job, lines: PvLine[]): LiveLine[] {
    return lines.filter((line) => line?.pv.length).map((line) => ({ score: userScore(line, job.position.fen, this.user), pv: line.pv }));
  }

  private publish(job: Job) {
    job.flush = null;
    if (this.job !== job || !job.latest.length) return;
    const depth = job.latest[0].depth;
    const lines = this.convert(job, job.latest);
    const rows = steady(job.order, lines);
    job.order = rows.map((row) => row.pv[0]);
    job.shownAt = Date.now();
    this.store(job.key, { depth, lines, rows, ready: depth >= VERDICT_DEPTH || job.late, done: false, width: job.width });
    this.emit();
  }

  private schedule(job: Job) {
    if (job.flush || job.width === 1) return;
    const wait = job.shownAt + UPDATE_MS - Date.now();
    if (wait <= 0) this.publish(job);
    else job.flush = setTimeout(() => this.publish(job), wait);
  }

  private start(position: Position, width: number, depth: number, ms: number): Job {
    const job: Job = {
      key: keyOf(position.fen),
      position,
      width,
      abort: new AbortController(),
      latest: [],
      order: [],
      shownAt: 0,
      late: false,
      timers: [],
      flush: null,
      waiters: [],
    };
    this.job = job;
    job.timers.push(
      setTimeout(() => {
        if (this.job !== job) return;
        this.end(job);
        job.abort.abort();
        this.fail(job);
      }, ms + GIVE_UP_MS),
    );
    if (width > 1) {
      job.timers.push(
        setTimeout(() => {
          job.late = true;
          if ((job.latest[0]?.depth ?? 0) < VERDICT_DEPTH) this.schedule(job);
        }, VERDICT_MS),
      );
    }
    this.engine
      .search({
        moves: position.path,
        limit: { depth, movetime: ms },
        multiPv: width,
        consistent: true,
        signal: job.abort.signal,
        onLines: (lines) => {
          if (this.job !== job) return;
          job.latest = lines;
          this.schedule(job);
        },
      })
      .then(
        (result) => {
          if (this.job !== job) return;
          this.end(job);
          const found = result.lines.filter(Boolean);
          const source = found.length ? found : job.latest;
          if (!source.length) return this.fail(job);
          const lines = this.convert(job, source);
          const entry: Entry = { depth: source[0].depth, lines, rows: lines, ready: true, done: true, width };
          this.store(job.key, entry);
          this.emit();
          for (const waiter of job.waiters) waiter.resolve(entry);
        },
        (error) => {
          if (this.job !== job) return;
          console.error('Live search failed', error);
          this.end(job);
          this.fail(job);
        },
      );
    return job;
  }

  private fail(job: Job) {
    this.failed = true;
    this.emit();
    for (const waiter of job.waiters) waiter.reject(new Error('failed'));
  }
}
