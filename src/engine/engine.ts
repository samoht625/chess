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
  limit: { depth: number } | { movetime: number };
  multiPv?: number;
  /** Use Stockfish's own strength limiter. */
  elo?: number;
}

export interface SearchResult {
  best: string | null;
  lines: PvLine[];
}

const INFO = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?.*? pv (.+)$/;
const STALL_MS = 12_000;

export class Engine {
  private createTransport: () => Transport;
  private transport!: Transport;
  private booted!: Promise<void>;
  private tail: Promise<unknown> = Promise.resolve();
  private listener: ((line: string) => void) | null = null;
  private fail: ((error: Error) => void) | null = null;
  private applied = new Map<string, string>();
  private disposed = false;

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
      const settle = (finish: () => void) => {
        clearTimeout(timer);
        this.listener = null;
        this.fail = null;
        finish();
      };
      const timer = setTimeout(() => settle(() => reject(new Error('Engine stalled'))), timeout);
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

  private async run({ moves, fen, limit, multiPv = 1, elo }: SearchRequest): Promise<SearchResult> {
    await this.booted;
    const lines: PvLine[] = [];
    let best: string | null = null;
    const base = fen ? `fen ${fen}` : 'startpos';
    const commands = [
      ...this.setOption('MultiPV', String(multiPv)),
      ...this.setOption('UCI_LimitStrength', String(elo !== undefined)),
      ...(elo !== undefined ? this.setOption('UCI_Elo', String(Math.round(elo))) : []),
      `position ${base}${moves.length ? ` moves ${moves.join(' ')}` : ''}`,
      'depth' in limit ? `go depth ${limit.depth}` : `go movetime ${Math.round(limit.movetime)}`,
    ];
    const budget = 'movetime' in limit ? limit.movetime + STALL_MS : STALL_MS * 2;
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
          lines[Number(match[2]) - 1] = {
            depth: Number(match[1]),
            cp: match[3] === 'cp' ? score : null,
            mate: match[3] === 'mate' ? score : null,
            pv: match[6].split(' '),
          };
        }
        return false;
      },
      budget,
    );
    return { best, lines };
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
    this.transport.post('stop');
  }

  dispose() {
    this.disposed = true;
    this.transport.terminate();
    this.fail?.(new Error('Engine disposed'));
  }
}
