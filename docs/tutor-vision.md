# A chess tutor grounded in your own games

The goal is the best chess tutor anywhere for one kind of player: someone who plays real, rated ten-minute games and wants each one to make them better. Nothing in it is abstract. Every lesson, every practice position and every piece of advice comes from a game Tido actually played against one of the computer opponents.

This document is the long view. It is split into phases so that each one ships on its own. **Phase 1 is the new review and is specified in full in [review-mode-design.md](review-mode-design.md).** Later phases are described here in enough detail to keep Phase 1 from painting them into a corner.

## What a great coach does, and what the app does today

After a game a good coach sits down with you at the board and does six things:

1. Goes straight to the moments that decided the game.
2. Asks before telling: "What does this move allow?", "What would you play now?"
3. Answers every "but what if I go here?" by playing the reply on the board.
4. Names the pattern, so the next time you meet it you recognise it.
5. Brings the same position back a few days later to see whether it stuck.
6. Knows your habits across many games and tells you the one thing to work on next.

The app today does the first well: it finds the three costliest moves and replays two engine lines for each. It does none of the other five. The review tells and shows, but never asks. The board cannot be touched. Nothing is remembered from one game to the next.

## The loop

Playing real games stays at the centre. Everything else is a short step around it.

```mermaid
flowchart LR
    Play["Play a real game"] --> Review["Review: three coached lessons"]
    Review --> Model["What the tutor knows about you"]
    Model --> Practice["Warm-up: your own positions come back"]
    Model --> Focus["One focus for the next game"]
    Model --> Opponent["An opponent that tests it"]
    Practice --> Play
    Focus --> Play
    Opponent --> Play
```

- **Play** is unchanged: ten minutes each, rated, against an opponent with a name and habits.
- **Review** turns the game's three costliest moments into three short lessons. Phase 1.
- **The model** is what the tutor remembers: which patterns keep costing him material, which are fading, how he uses his clock.
- **Warm-up, focus and opponent** are the three ways the model reaches the next game: a minute of his own positions, one sentence to keep in mind, and an opponent picked to test it.

A full turn of the loop should cost about four minutes on top of the game: one for the warm-up, three for the review.

## Principles

These hold in every phase.

1. **Real games are the curriculum.** No puzzle sets, no lessons written in advance. A position only appears because he played it.
2. **Think first, then see.** Every lesson and every practice position opens with a question answered on the board. Trying to find the answer, even wrongly, is what makes it stick.
3. **The board is always live.** Any move he tries gets an answer: how good it is, the reply that punishes it, and the line that follows.
4. **Every claim is shown.** A sentence about the position always comes with arrows on the board and an engine line he can step through. No number appears without words beside it.
5. **Name it to keep it.** Each mistake belongs to a pattern with a plain name and one habit that prevents it. The same names come back across games, so progress can be counted.
6. **One thing at a time.** One question on screen, one focus per game, one button that moves things on.
7. **Quick, and never a chore.** Anything can be skipped with one tap, nothing is locked, and there are no streaks to protect apart from the daily game that exists today.
8. **It stays on the device.** Games, patterns and practice live in the browser, as the games do now. Nothing in Phases 1 to 4 needs a server.

## What the tutor knows about you

The model is built from small, plain records. Phase 1 starts writing them; later phases read them.

| Record | What it holds | Written from |
| --- | --- | --- |
| **Moment** | One costly move: the position, the move played, the better move, the line that punishes it, its pattern, how much it cost, how long he thought and how much time he had | Phase 1, for the three lessons of each game. Phase 2 adds up to four more per game |
| **Lesson result** | Whether he found the punishing reply and the better move alone, with a hint, or was shown | Phase 1 |
| **Pattern** | One of about twenty named mistakes, each in one of seven skills (piece safety, seeing their threats, taking your chances, king safety, opening play, planning, endgames) | Phase 1 |
| **Card** | A moment's practice schedule: when it is due, how often it was found | Phase 2 |
| **Pattern history** | For each pattern, which of the last games it cost material in, and what it cost | Phase 2 counts, Phase 3 shows |
| **Focus** | The one pattern to work on now, and since when | Phase 3 |

Two facts about him come free with every move and are easy to miss: the **time he spent** on it and the **time he had left**. A blunder played in four seconds with nine minutes on the clock is a different problem from one played with twenty seconds left, and the tutor says so from Phase 1.

## Phases

| Phase | Name | What Tido gets |
| --- | --- | --- |
| **1** | The coached review | The three mistakes become three short lessons he answers on the board, with hints. Any move he tries is answered with the engine's line in plain words. Each mistake gets a pattern and a habit. A recap names what to watch in the next game |
| 2 | It comes back | A one-minute warm-up before a game: three of his own positions, spaced so the ones he missed return sooner. Each lesson links to the last time the same pattern cost him |
| 3 | It knows you | A page of his patterns: what keeps costing games, what is improving, how he uses the clock. One coach's focus, shown before the game and checked after it |
| 4 | It trains you | An opponent picked to test the focus. "Play it from here": take any position from a review and play it out against the same opponent |
| 5 | It talks | Questions in his own words, answered from engine lines. A weekly summary. Sync between devices. Exploratory, and the only phase that needs a server |

### Phase 1: the coached review (build now)

The post-game review is rebuilt around one idea: he moves pieces and the coach answers.

- **Lessons.** Each of the three moments opens with a question instead of an answer. When his move was punished: "How did Bruno punish it?", answered by playing Bruno's move. Then, always: "Find a better move", with two hints and as many tries as he likes. A wrong try is answered on the board with the reply that punishes it.
- **Why, on the board.** The punishing line and the better line each end in what they cost or win, in words ("Down a knight for a pawn"). Threats are drawn: the pieces under attack are ringed and the attacker's arrows point at them.
- **Exploring.** Once a question is answered the board is free. Any move for either side gets a verdict, the engine's best reply as an arrow, and up to three lines. A trail under the board shows where he is and takes him back.
- **Patterns.** Every lesson ends with the name of its pattern and one habit for the next game.
- **Recap.** What the three lessons were, how many he found himself, and the one habit to take into the next game.
- **Full game.** Every move with its mark, the graph, and live lines from any position.

It also starts the model: each moment is saved with its pattern, and each lesson with how he did.

Full specification, layouts for the Duo open, a phone and a desktop, copy, edge cases and acceptance criteria: [review-mode-design.md](review-mode-design.md). Mockups: [review-mockups/](review-mockups/).

**Phase 1 is done when** every acceptance criterion in [section 18 of the specification](review-mode-design.md#18-acceptance-criteria) passes. In short:

- A review opens on a question with the answer nowhere on screen, and can be finished by taps alone or by playing moves.
- Any legal move in any review position gets a verdict in plain words and the engine's reply within about a second on his phone, with the board never stalling.
- On the Duo open nothing crosses the fold, nothing scrolls, and the board is at least as large as it is today.
- Each finished review leaves behind three moments with a pattern and a result each, which is all Phase 2 needs to start.

### Phase 2: it comes back

Mistakes fade unless they are met again. Phase 2 brings each one back at growing intervals, using nothing but his own positions.

- **Cards.** Every lesson becomes a card: the position, the side to move, the pattern, and where it came from ("Your game against Bruno, Dec 31"). Up to four more moments per game, the next costliest ones the analysis already finds, become cards too, without a full lesson.
- **Warm-up.** The home screen offers "3 positions from your own games, about a minute" when cards are due. Each is answered like a lesson's second question: play a good move, with hints. The score is hidden until he answers. Any move that keeps the position's value counts, checked by the engine at that moment, so there is no single "book" answer to memorise.
- **Spacing.** Five boxes: 1, 3, 7, 16 and 35 days. Found without a hint moves a card up one box; found with help keeps it where it is; shown sends it back to the first. After the fifth it is retired. At most three cards per warm-up, oldest due first, never two of the same pattern in a row.
- **Seen before.** A lesson whose pattern has cost him before links to the most recent time: "Forks: 3 of your last 10 games. Last: Dec 12, move 18."
- **One thing done well.** Each recap also shows his best move of the game, found the same way the mistakes are: the move where he played the engine's choice and every other move was much worse.
- **Backfill.** Saved games without a current review are analysed one at a time while the home screen is idle, so the deck and the counts do not start empty.

It is ready when a card missed today is offered again tomorrow, one found cleanly is not offered for three days, and a warm-up of three takes under ninety seconds.

Mockups: [home with a warm-up](review-mockups/png/12-home-warm-up-and-focus--duo.png), [a warm-up position](review-mockups/png/13-warm-up-position--duo.png).

### Phase 3: it knows you

By now there is history. Phase 3 shows it and draws one conclusion from it.

- **Your patterns.** A page that ranks his patterns by what they cost over the last ten games, with a strip per pattern showing which games it hit and whether it is fading. Each opens to its most recent examples on the board.
- **Coach's focus.** One pattern at a time: the one that costs most, came up recently, and has a habit that prevents it. It stays until it has stayed out of three games in a row or for ten games, whichever comes first.
- **Before the game.** The focus is one sentence on the home screen: "Before you move a piece, check what it protects." No pop-up, nothing to dismiss.
- **After the game.** The recap opens with a focus check: "Removed the guard: none this game", or the moment where it happened.
- **The clock.** How often his costly moves were played in under five seconds with time to spare, and how often with under thirty seconds left. These are patterns like any other and can become the focus.
- **Practise a pattern.** From the page, five of his own positions of one pattern, drawn from the cards.

It is ready when the focus shown before a game is the same one the recap checks after it, and the page's counts match the saved games exactly.

Mockup: [your patterns](review-mockups/png/14-your-patterns--duo.png).

### Phase 4: it trains you

The opponents already have names, styles and habits. Phase 4 points them at what he needs.

- **Coach's pick.** Next to the rating on the home screen, a suggested opponent with a reason: "Bruno goes after loose pieces", picked because the focus is Removed the guard. A player who falls for forks meets a trickster; one who drifts in endgames meets someone who trades down. He can always pick someone else.
- **Rating that keeps him stretching.** The suggestion leans a little below his rating after three losses and a little above after three wins, so that games stay winnable and worth winning.
- **Play it from here.** From any review position, "Play it out against Bruno": the same opponent, the clock each side had, unrated. Take the better move and see whether he can hold the position; take a won position he drew and convert it.
- **Second chance.** The recap offers the game's turning point as a position to play from, once.

It is ready when a game started from a review position never touches the rating or the streak, and the suggested opponent changes when the focus does.

### Phase 5: it talks (exploratory)

Everything so far is built from templates, and that is a feature: each sentence is tied to an engine line and cannot be wrong about the board. A language model could make the coach conversational, and could also make it confidently wrong.

- **Ask the coach.** A question in his own words about the position on the board ("why not castle long?"), answered only from lines the engine has checked, with the line shown.
- **Weekly summary.** Games played, rating change, the focus and how it went.
- **Sync.** The same history on the Duo and the desktop.

This phase needs a server, accounts and a cost per answer, and it is only worth doing if Phases 1 to 4 are used every day. It is listed so that nothing earlier rules it out.

## What is deliberately left out

- **Puzzle collections, courses and opening theory.** They are everywhere already and none of them are about his games.
- **Help during a game.** Games are rated. The tutor speaks before and after, never during.
- **More streaks, points, levels or leaderboards.** The daily game streak stays as it is. Progress is shown as what it is: patterns that stop costing him games, and a rating.
- **A second engine or a cloud engine.** The bundled Stockfish is strong enough to coach a club player and works offline.

## How we will know it works

Measured from data the app already holds, on the device:

- **Rating** over the last 20 games, as the home screen shows today.
- **Recurrence:** how many of the last ten games the focus pattern cost material in. This is the number the tutor exists to bring down.
- **Found alone:** the share of lesson questions answered without a hint or a reveal.
- **Finished reviews:** the share of games whose review reached the recap.
- **Time:** a review under four minutes, a warm-up under ninety seconds.
