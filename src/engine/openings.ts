/** Common openings. They name the position on screen and vary how the opponent starts. */
const OPENINGS: [name: string, moves: string][] = [
  ["King's Pawn", 'e4 e5'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
  ['Ruy Lopez, Berlin Defence', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6'],
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6'],
  ['Two Knights Defence', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4'],
  ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4'],
  ['Petrov Defence', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5'],
  ['Philidor Defence', 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6'],
  ['Vienna Game', 'e4 e5 Nc3 Nf6 Bc4 Nc6 d3 Bc5'],
  ["King's Gambit", 'e4 e5 f4 exf4 Nf3 g5'],
  ["Bishop's Opening", 'e4 e5 Bc4 Nf6 d3 c6 Nf3 d5'],
  ['Sicilian Defence', 'e4 c5'],
  ['Sicilian Defence, Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['Sicilian Defence, Dragon', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['Sicilian Defence, Sveshnikov', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['Sicilian Defence, Taimanov', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7'],
  ['Sicilian Defence, Alapin', 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6'],
  ['Sicilian Defence, Closed', 'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7'],
  ['French Defence', 'e4 e6 d4 d5'],
  ['French Defence, Winawer', 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+'],
  ['French Defence, Classical', 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7'],
  ['French Defence, Advance', 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6'],
  ['French Defence, Exchange', 'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6'],
  ['Caro-Kann Defence', 'e4 c6 d4 d5'],
  ['Caro-Kann Defence, Classical', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6'],
  ['Caro-Kann Defence, Advance', 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5'],
  ['Scandinavian Defence', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6'],
  ['Pirc Defence', 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7'],
  ['Modern Defence', 'e4 g6 d4 Bg7 Nc3 d6'],
  ['Alekhine Defence', 'e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4'],
  ["Queen's Pawn", 'd4 d5'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O'],
  ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5'],
  ['Slav Defence', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5'],
  ['Semi-Slav Defence', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7'],
  ['London System', 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6'],
  ['London System', 'd4 Nf6 Bf4 e6 e3 c5 c3 Nc6'],
  ['Colle System', 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3 Nc6'],
  ['Indian Game', 'd4 Nf6'],
  ["King's Indian Defence", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O'],
  ['Nimzo-Indian Defence', 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5'],
  ["Queen's Indian Defence", 'd4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2 Be7'],
  ['Grünfeld Defence', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3'],
  ['Benoni Defence', 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6'],
  ['Catalan Opening', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O'],
  ['Trompowsky Attack', 'd4 Nf6 Bg5 e6 e4 h6'],
  ['Dutch Defence', 'd4 f5 g3 Nf6 Bg2 e6 Nf3 Be7'],
  ['English Opening', 'c4'],
  ['English Opening, Four Knights', 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5'],
  ['English Opening, Symmetrical', 'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7'],
  ['Réti Opening', 'Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7'],
  ["King's Indian Attack", 'Nf3 d5 g3 Nf6 Bg2 c6 O-O Bg4'],
];

const LINES = OPENINGS.map(([name, moves]) => ({ name, moves: moves.split(' ') }));

function commonPrefix(a: string[], b: string[]) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Name of the opening whose defining moves the game followed furthest. */
export function openingName(sans: string[]): string | null {
  let best: string | null = null;
  let depth = 0;
  for (const { name, moves } of LINES) {
    // Four or five plies define most openings; the rest of the line is only for the book.
    const needed = Math.min(moves.length, name.includes(',') ? 6 : 5);
    const shared = commonPrefix(sans, moves);
    if (shared >= needed && shared > depth) {
      best = name;
      depth = shared;
    }
  }
  return best;
}

const BOOK_DEPTH = Math.max(...LINES.map(({ moves }) => moves.length));
const BOOK_ANCHORS: [elo: number, plies: number][] = [
  [600, 4],
  [1000, 7],
  [1200, 8],
  [1600, BOOK_DEPTH],
];

/** How many plies of the book a rating follows. */
export function bookDepth(elo: number): number {
  const upper = BOOK_ANCHORS.findIndex(([anchor]) => anchor >= elo);
  if (upper === 0) return BOOK_ANCHORS[0][1];
  if (upper < 0) return BOOK_DEPTH;
  const [lowElo, low] = BOOK_ANCHORS[upper - 1];
  const [highElo, high] = BOOK_ANCHORS[upper];
  return Math.round(low + ((high - low) * (elo - lowElo)) / (highElo - lowElo));
}

/** Popular first moves and replies, weighted up over rarer choices. */
const POPULAR: Record<string, number> = { e4: 2, d4: 1.6, e5: 1.5, c5: 1.5, d5: 1.6, Nf6: 1.6 };

export function bookMove(sans: string[], elo: number, random: () => number = Math.random): string | null {
  if (sans.length >= bookDepth(elo)) return null;
  const weights = new Map<string, number>();
  for (const { moves } of LINES) {
    if (moves.length <= sans.length || commonPrefix(sans, moves) !== sans.length) continue;
    const next = moves[sans.length];
    const boost = sans.length < 2 ? (POPULAR[next] ?? 0.7) : 1;
    weights.set(next, (weights.get(next) ?? 0) + boost);
  }
  let roll = random() * [...weights.values()].reduce((sum, w) => sum + w, 0);
  for (const [next, weight] of weights) {
    roll -= weight;
    if (roll <= 0) return next;
  }
  return null;
}
