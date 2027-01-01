import { isSuspended, onSuspend } from '../platform.ts';

/** A UCI transport: the browser uses a Web Worker, scripts use a child process. */
export interface Transport {
  post(command: string): void;
  onLine(handler: (line: string) => void): void;
  onError(handler: (error: Error) => void): void;
  terminate(): void;
}

export interface PvLine {
  depth: number;
  /** Centipawns from the side to move, or null when a mate is found. */
  cp: number | null;
  /** Moves to mate; negative when the side to move is being mated. */
  mate: number | null;
  pv: string[];
}

export interface SearchRequest {
  /** UCI moves from the starting position, so the engine sees repetitions. */
  moves: string[];
  /** Start from this position instead of the initial one. */
  fen?: string;
  /** A depth with a `movetime` stops at whichever comes first. */
  limit: { depth: number; movetime?: number } | { movetime: number };
  multiPv?: number;
  /** Use Stockfish's own strength limiter. */
  elo?: number;
  /** Search only these root moves. */
  searchmoves?: string[];
  /** Return the deepest fully searched set of lines, all at one depth. */
  consistent?: boolean;
  /** Receives the lines found so far each time a depth completes. */
  onLines?: (lines: PvLine[]) => void;
  /** Ends this search early, even before it has started. */
  signal?: AbortSignal;
}

export interface SearchResult {
  best: string | null;
  lines: PvLine[];
  /** True when `stop()` cut the search short. */
  stopped?: boolean;
}

const INFO = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?.*? pv (.+)$/;
const STALL_MS = 12_000;

/** The deepest iteration whose lines are all present and start with different moves. */
function settled(depths: Map<number, PvLine[]>, fallback: PvLine[]): PvLine[] {
  const sets = [...depths.entries()].sort(([a], [b]) => b - a).map(([, set]) => set.filter(Boolean));
  const width = Math.max(0, ...sets.map((set) => set.length));
  return sets.find((set) => set.length === width && new Set(set.map((line) => line.pv[0])).size === width) ?? fallback;
}

export class Engine {
  private createTransport: () => Transport;
  private transport!: Transport;
  private booted!: Promise<void>;
  private tail: Promise<unknown> = Promise.resolve();
  private listener: ((line: string) => void) | null = null;
  private fail: ((error: Error) => void) | null = null;
  private applied = new Map<string, string>();
  private disposed = false;
  private stopping = false;

  constructor(createTransport: () => Transport) {
    this.createTransport = createTransport;
    this.boot();
  }

  private boot() {
    this.applied.clear();
    this.transport = this.createTransport();
    this.transport.onLine((line) => this.listener?.(line));
    this.transport.onError((error) => this.fail?.(error));
    this.booted = this.exchange(['uci'], (line) => line === 'uciok').then(() =>
      this.exchange(['isready'], (line) => line === 'readyok'),
    );
    this.booted.catch(() => {});
  }

  /** Send commands and resolve once `done` accepts an output line. */
  private exchange(commands: string[], done: (line: string) => boolean, timeout = STALL_MS * 3): Promise<void> {
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const arm = () => {
        clearTimeout(timer);
        // Time spent in the background is no stall.
        if (!isSuspended()) timer = setTimeout(() => settle(() => reject(new Error('Engine stalled'))), timeout);
      };
      const off = onSuspend(arm);
      const settle = (finish: () => void) => {
        off();
        clearTimeout(timer);
        this.listener = null;
        this.fail = null;
        finish();
      };
      arm();
      this.fail = (error) => settle(() => reject(error));
      this.listener = (line) => {
        if (done(line)) settle(resolve);
      };
      for (const command of commands) this.transport.post(command);
    });
  }

  ready(): Promise<void> {
    return this.booted;
  }

  search(request: SearchRequest): Promise<SearchResult> {
    const run = this.tail.then(async () => {
      try {
        return await this.run(request);
      } catch (error) {
        if (this.disposed) throw error;
        // iOS can kill a worker under memory pressure, so one fresh start is worth it.
        this.transport.terminate();
        this.boot();
        return this.run(request);
      }
    });
    this.tail = run.catch(() => {});
    return run;
  }

  private setOption(name: string, value: string): string[] {
    if (this.applied.get(name) === value) return [];
    this.applied.set(name, value);
    return [`setoption name ${name} value ${value}`];
  }

  private async run({ moves, fen, limit, multiPv = 1, elo, searchmoves, consistent, onLines, signal }: SearchRequest): Promise<SearchResult> {
    await this.booted;
    if (signal?.aborted) return { best: null, lines: [], stopped: true };
    this.stopping = false;
    const lines: PvLine[] = [];
    const depths = new Map<number, PvLine[]>();
    let best: string | null = null;
    const base = fen ? `fen ${fen}` : 'startpos';
    const go = [
      'go',
      ...('depth' in limit ? [`depth ${limit.depth}`] : []),
      ...(limit.movetime !== undefined ? [`movetime ${Math.round(limit.movetime)}`] : []),
      ...(searchmoves?.length ? [`searchmoves ${searchmoves.join(' ')}`] : []),
    ].join(' ');
    const commands = [
      ...this.setOption('MultiPV', String(multiPv)),
      ...this.setOption('UCI_LimitStrength', String(elo !== undefined)),
      ...(elo !== undefined ? this.setOption('UCI_Elo', String(Math.round(elo))) : []),
      `position ${base}${moves.length ? ` moves ${moves.join(' ')}` : ''}`,
      go,
    ];
    const budget = limit.movetime !== undefined ? limit.movetime + STALL_MS : STALL_MS * 2;
    // How many lines a full depth holds: fewer than `multiPv` when there are fewer legal moves.
    let width = 1;
    let streamed = 0;
    const stream = (depth: number) => {
      const set = depths.get(depth)?.filter(Boolean);
      if (!onLines || !set || depth <= streamed || new Set(set.map((line) => line.pv[0])).size < set.length) return;
      streamed = depth;
      onLines(set);
    };
    const abort = () => this.stop();
    signal?.addEventListener('abort', abort);
    await this.exchange(
      commands,
      (line) => {
        if (line.startsWith('bestmove')) {
          const move = line.split(' ')[1];
          best = move && move !== '(none)' ? move : null;
          return true;
        }
        const match = INFO.exec(line);
        if (match && !match[5]) {
          const score = Number(match[4]);
          const index = Number(match[2]) - 1;
          const pvLine: PvLine = {
            depth: Number(match[1]),
            cp: match[3] === 'cp' ? score : null,
            mate: match[3] === 'mate' ? score : null,
            pv: match[6].split(' '),
          };
          lines[index] = pvLine;
          if (consistent || onLines) {
            const set = depths.get(pvLine.depth) ?? [];
            set[index] = pvLine;
            depths.set(pvLine.depth, set);
            if (onLines) {
              width = Math.max(width, index + 1);
              // A new depth means the one before it is complete.
              if (index === 0 && pvLine.depth > 1) stream(pvLine.depth - 1);
              if (index + 1 >= (streamed ? width : multiPv)) stream(pvLine.depth);
            }
          }
        }
        return false;
      },
      budget,
    ).finally(() => signal?.removeEventListener('abort', abort));
    const result: SearchResult = { best, lines: consistent ? settled(depths, lines) : lines };
    if (this.stopping) result.stopped = true;
    return result;
  }

  /** Forget the previous game so hash entries do not leak between games. */
  newGame() {
    this.tail = this.tail
      .then(() => this.booted)
      .then(() => this.exchange(['ucinewgame', 'isready'], (line) => line === 'readyok'))
      .catch(() => {});
  }

  /** End the current search early; its promise still resolves. */
  stop() {
    this.stopping = true;
    this.transport.post('stop');
  }

  dispose() {
    this.disposed = true;
    this.transport.terminate();
    this.fail?.(new Error('Engine disposed'));
  }
}
