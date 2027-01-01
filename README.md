# Chess

Single-player chess at [chess.tido.site](https://chess.tido.site). Ten minutes each against Stockfish at a rating you pick, then a coached review of your three costliest mistakes: find the reply that punishes each one and a better move, and try any other move on the board to see why it works or fails.

It is a static site: TypeScript, React and Vite, with Stockfish 19 (lite, single-threaded WASM) in a Web Worker. No backend, CDN or special response headers are needed. Rating, daily streak and the last 40 games, with their reviews and how you did in each lesson, live in `localStorage` under `chess.v1`.

## Run it

```bash
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run build` | Typechecks and builds `dist/` |
| `npm test` | Checks the daily streak rules, the game endings, the review's lessons, verdicts and live search, the opponent, and the iOS app's haptics and layout |
| `npm run smoke` | Plays games against `dist/` in headless Chrome and saves screenshots to `smoke-output/` |
| `npm run e2e` | Plays through the review of a sample game against `dist/` at 951×669 and 390×844 and checks its layout |
| `npm run calibrate` | Measures the opponent levels by playing them against each other |
| `scripts/deploy-nuc.sh` | Installs, builds and puts the Umami tag back into `dist/index.html` |

## How it works

- **Opponent strength.** Every rating from 600 to 2800 uses one human-like model. Stockfish scores a handful of candidate moves at a depth that grows with rating, and the opponent usually picks one of the best few, takes obvious captures and mates, and now and then makes a mistake that looked good at first glance. `src/engine/opponent.ts` holds the model and its rating anchors.
- **Opponent character.** Each game has a named opponent with its own style and opening repertoire (`src/engine/persona.ts`). `src/engine/instinct.ts` adds the habits people play by: following a plan, noticing nearby moves, trading when ahead and pushing passed pawns. `src/engine/conduct.ts` sets how long it thinks and when it resigns or agrees a draw.
- **Rating.** Standard Elo with K = 32.
- **Daily streak.** One finished game per calendar day in `America/Los_Angeles`.
- **Endings.** The last move lands, the kings are marked, and after a pause the result card arrives beside or below the board. `src/lib/ending.ts` holds the timing and the words. The review is worked out in the background from the moment the game ends (`src/useAnalysis.ts`).
- **Review.** Two workers score every position, then look deeper at the worst moves. `src/review/analyze.ts` picks the moments by lost winning chances, and `src/review/explain.ts` gives each a pattern from `src/review/patterns.ts` and the engine lines that show it. Each mistake is a short lesson (`src/review/lesson.ts`): find the punishing reply, then a better move. Outside a question the board is live: `src/review/lines.ts` models branching and coming back, `src/review/live.ts` runs one capped search at a time on the app's engine, and `src/review/verdict.ts` and `src/review/walkthrough.ts` put each move into words. Tuning numbers are in `src/review/config.ts`. The design is in [docs/review-mode-design.md](docs/review-mode-design.md).

## iOS app

The same code ships as the iOS app **Tiny Chess**, listed on the App Store as Tiny Chess Tutor. A small Swift shell in `ios/` shows a bundled build of the site in a web view, so the game, the engine and the review all run offline on the device.

| Command | What it does |
| --- | --- |
| `npm run build:ios` | Typechecks and builds the app's bundle in `ios/Game/` |
| `npm run ios` | Builds the bundle and opens the project in Xcode 27.2 or later |
| `npm run e2e:ios` | Runs the bundle in headless Chrome against a stand-in shell: haptics, pausing, settings, saving and each device's layout |
| `npm run assets:icons` | Renders the app icon and launch logo from `ios/icon.svg` |
| `npm run assets:store` | Renders the App Store screenshots from the bundle |

- `src/platform.ts` holds the hooks the shell fills in. The website keeps their defaults.
- `src/ios/` connects those hooks to the shell, runs the engine from the bundled files and fits the layout to safe areas, the iPhone Duo's camera and hinge, and iPad.
- On iPad, `src/ios/ipad.css` fits every size in both orientations, Split View, Slide Over and Stage Manager windows. Resizing keeps the game and its clock. Pieces move with touch, Apple Pencil, a trackpad or a keyboard; Settings lists the shortcuts.
- `src/lib/haptics.ts` decides what is felt, and `ios/TinyChess/Haptics.swift` holds the patterns. Sound and haptics have switches in Settings.
- Games are saved in a file in the app's Application Support folder. Leaving the app pauses the clock, and streak days follow the device's time zone.
- `public/privacy/` and `public/support/` are the pages the listing links to.

A push to `main` that changes the app uploads a build to TestFlight through `.github/workflows/ios-testflight.yml`. [app-store/README.md](app-store/README.md) covers the listing and releases.

## Licences

The app is GPL-3.0-or-later because it bundles [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 by Nathan Rugg and Chess.com, based on [Stockfish](https://github.com/official-stockfish/Stockfish). It is unmodified, in `public/assets/engine/` with its licence.

The pieces are a simplified redraw of [Meridian](https://github.com/kmar/chess_svg_piece_sets) by Martin Sedlák, which is CC0 1.0 (public domain).
