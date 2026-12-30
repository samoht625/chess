import { seeded, skillOf, type Persona } from './persona.ts';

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

/** Longer theory for stronger players. */
const DEEPER = [
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O',
  'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6 c3 Na5',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4 Nxc6 bxc6 Bd3 d5',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6',
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7 Be3 a6 Qd2 Nf6',
  'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4 Qc7',
  'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7 f4 O-O',
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7',
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Nd7 O-O Ne7',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6',
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4',
  'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 Bb3 cxd4',
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6',
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6',
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5',
  'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6',
  'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O',
  'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6 O-O Be7',
  'Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7 O-O O-O b3 c5 Bb2 Nc6',
].map((moves) => moves.split(' '));

/** Habits of newer players: early queen raids, quick attacks and simple setups. */
const CASUAL = [
  'e4 e5 Bc4 Nc6 Qh5 g6 Qf3 Nf6',
  'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5',
  'e4 e5 d4 exd4 Qxd4 Nc6 Qe3 Nf6',
  'e4 e5 Nf3 d6 Bc4 Bg4 Nc3',
  'e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4 Nxd4',
  'e4 d5 exd5 Qxd5 Nc3 Qd8 d4 Nf6',
  'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3',
  'd4 d5 Nf3 Nf6 e3 e6 Bd3 Bd6 O-O O-O',
  'd4 d5 c4 dxc4 e3 e5 Bxc4',
  'e4 e5 Nf3 Nc6 Bc4 h6 d4',
  'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6',
].map((moves) => moves.split(' '));

export const BOOK_LINES = [...LINES.map(({ moves }) => moves), ...DEEPER, ...CASUAL];

const BOOK_DEPTH = Math.max(...LINES.map(({ moves }) => moves.length));
const DEEP_DEPTH = Math.max(...DEEPER.map((moves) => moves.length));
const BOOK_ANCHORS: [elo: number, plies: number][] = [
  [600, 4],
  [1000, 7],
  [1200, 8],
  [1600, BOOK_DEPTH],
  [2000, 12],
  [2600, DEEP_DEPTH],
];

/** How many plies of the book a rating follows. */
export function bookDepth(elo: number): number {
  const upper = BOOK_ANCHORS.findIndex(([anchor]) => anchor >= elo);
  if (upper === 0) return BOOK_ANCHORS[0][1];
  if (upper < 0) return DEEP_DEPTH;
  const [lowElo, low] = BOOK_ANCHORS[upper - 1];
  const [highElo, high] = BOOK_ANCHORS[upper];
  return Math.round(low + ((high - low) * (elo - lowElo)) / (highElo - lowElo));
}

/** How popular each opening family is with beginners and with masters. */
const TASTE: [family: string, beginner: number, master: number][] = [
  ["King's Pawn", 3, 1],
  ['Italian', 3, 1.2],
  ['Two Knights', 1.6, 1],
  ['Four Knights', 2.2, 0.5],
  ['Scotch', 1.6, 0.8],
  ['Ruy Lopez', 1, 1.5],
  ['Ruy Lopez, Berlin', 0.3, 1.4],
  ['Philidor', 1.8, 0.2],
  ['Vienna', 1.2, 0.5],
  ["King's Gambit", 1.4, 0.2],
  ["Bishop's", 1.6, 0.3],
  ['Petrov', 0.8, 1],
  ['Sicilian', 0.6, 1.6],
  ['Sicilian Defence, Sveshnikov', 0.2, 1.3],
  ['Sicilian Defence, Dragon', 1, 0.6],
  ['French', 1, 0.8],
  ['French Defence, Exchange', 2, 0.3],
  ['Caro-Kann', 0.9, 1.1],
  ['Scandinavian', 2.6, 0.2],
  ['Pirc', 0.8, 0.4],
  ['Modern', 0.8, 0.3],
  ['Alekhine', 0.6, 0.2],
  ["Queen's Pawn", 1, 1.2],
  ['London', 2.4, 0.6],
  ['Colle', 1.4, 0.2],
  ["Queen's Gambit", 0.8, 1.4],
  ['Slav', 0.6, 1.2],
  ['Semi-Slav', 0.3, 1.3],
  ['Indian', 0.6, 1.4],
  ["King's Indian", 0.8, 0.8],
  ['Nimzo-Indian', 0.3, 1.5],
  ["Queen's Indian", 0.2, 1.1],
  ['Grünfeld', 0.2, 1.2],
  ['Benoni', 0.4, 0.5],
  ['Catalan', 0.2, 1.4],
  ['Trompowsky', 0.8, 0.5],
  ['Dutch', 0.6, 0.3],
  ['English', 0.3, 1.1],
  ['Réti', 0.3, 1.1],
];

const SHARP = /Sicilian|Gambit|King's Indian|Grünfeld|Benoni|Dutch|Scotch|Two Knights|Alekhine/;
const STEADY = /London|Colle|Caro-Kann|Berlin|Petrov|Slav|Exchange|Queen's Indian|Queen's Gambit Declined|Four Knights/;

function taste(name: string, elo: number): number {
  let found: (typeof TASTE)[number] | undefined;
  for (const entry of TASTE) if (name.startsWith(entry[0]) && (!found || entry[0].length > found[0].length)) found = entry;
  if (!found) return 1;
  const t = skillOf(elo);
  return found[1] + (found[2] - found[1]) * t;
}

/** Each opponent has a few favourite openings it returns to. */
function favourite(name: string, persona: Persona): number {
  const family = name.split(',')[0];
  const liking = seeded(`${persona.repertoire}:${family}`)();
  let weight = liking > 0.8 ? 4 : liking > 0.5 ? 1.2 : 0.35;
  if (SHARP.test(name)) weight *= 1 + 0.6 * persona.aggression;
  if (STEADY.test(name)) weight *= 1 - 0.6 * persona.aggression;
  return weight;
}

/** Share of the first moves at 600 and at 2800. */
const FIRST: Record<string, Record<string, [number, number]>> = {
  '': { e4: [80, 45], d4: [19, 38], c4: [0.5, 9], Nf3: [0.5, 8] },
  e4: { e5: [72, 35], c5: [8, 38], d5: [9, 1], e6: [5, 8], c6: [3, 11], d6: [1, 3], g6: [1, 2], Nf6: [1, 2] },
  d4: { d5: [75, 35], Nf6: [23, 62], f5: [2, 3] },
  'e4 e5': { Nf3: [62, 90], Bc4: [14, 3], Nc3: [6, 4], f4: [5, 1], d4: [5, 2], Qh5: [8, 0] },
  'd4 d5': { c4: [25, 70], Bf4: [40, 12], Nf3: [35, 18] },
  'e4 e5 Nf3 Nc6': { Bc4: [50, 30], Bb5: [15, 55], Nc3: [20, 5], d4: [15, 10] },
};

export function bookMove(sans: string[], elo: number, random: () => number = Math.random, persona?: Persona): string | null {
  const depth = bookDepth(elo);
  // A beginner who has started a favourite raid plays it out a little further.
  const casualDepth = elo < 1500 ? Math.max(depth, 6) : 0;
  if (sans.length >= Math.max(depth, casualDepth)) return null;
  const weights = new Map<string, number>();
  const add = (moves: string[], weight: number) => {
    if (moves.length <= sans.length || commonPrefix(sans, moves) !== sans.length) return;
    const next = moves[sans.length];
    weights.set(next, (weights.get(next) ?? 0) + weight);
  };
  if (sans.length < depth) {
    for (const { name, moves } of LINES) add(moves, taste(name, elo) * (persona ? favourite(name, persona) : 1));
    if (elo >= 1600) {
      for (const moves of DEEPER) {
        const name = openingName(moves) ?? '';
        add(moves, 0.5 * taste(name, elo) * (persona ? favourite(name, persona) : 1));
      }
    }
  }
  if (sans.length < casualDepth) {
    const share = Math.max(0.1, 1.6 * (1 - (elo - 600) / 900));
    for (const moves of CASUAL) {
      if (sans.length >= depth && LINES.some((line) => commonPrefix(line.moves, sans) === sans.length)) continue;
      if (elo >= 1100 && moves.includes('Qh5')) continue;
      const liking = persona ? 0.3 + 1.4 * seeded(`${persona.repertoire}:${moves.join('')}`)() : 1;
      add(moves, share * liking * (persona ? 1 + 0.5 * persona.aggression : 1));
    }
  }
  const first = FIRST[sans.join(' ')];
  if (first && sans.length < depth) {
    const t = skillOf(elo);
    for (const [next, weight] of weights) {
      const [low, high] = first[next] ?? [1, 1];
      if (next === 'Qh5' && elo >= 1100) {
        weights.set(next, 0);
        continue;
      }
      const liking = persona ? 0.4 + 1.6 * seeded(`${persona.repertoire}:${sans.join(' ')}:${next}`)() : 1;
      weights.set(next, weight > 0 ? (low + (high - low) * t) * liking : 0);
    }
  }
  let roll = random() * [...weights.values()].reduce((sum, w) => sum + w, 0);
  for (const [next, weight] of weights) {
    roll -= weight;
    if (roll <= 0) return next;
  }
  return null;
}
