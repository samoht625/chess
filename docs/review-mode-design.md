# The coached review: design specification

This is Phase 1 of the tutor described in [tutor-vision.md](tutor-vision.md). It replaces the post-game review in `src/components/Review.tsx`. The next engineer builds from this document and the mockups in [review-mockups/](review-mockups/).

Where a mockup and this text disagree, this text wins. Numbers that need tuning on a real phone are collected in [section 14](#14-numbers-in-one-place).

## Contents

1. [The change in one page](#1-the-change-in-one-page)
2. [Where the review stands today](#2-where-the-review-stands-today)
3. [Principles](#3-principles)
4. [Structure of the review](#4-structure-of-the-review)
5. [A lesson](#5-a-lesson)
6. [Exploring](#6-exploring)
7. [Full game](#7-full-game)
8. [Recap](#8-recap)
9. [The board](#9-the-board)
10. [The dock: bar, caption and trail](#10-the-dock-bar-caption-and-trail)
11. [Layouts](#11-layouts)
12. [Touch, mouse and keys](#12-touch-mouse-and-keys)
13. [The engine while reviewing](#13-the-engine-while-reviewing)
14. [Numbers in one place](#14-numbers-in-one-place)
15. [Words](#15-words)
16. [What is saved](#16-what-is-saved)
17. [States and edge cases](#17-states-and-edge-cases)
18. [Acceptance criteria](#18-acceptance-criteria)
19. [Where the code changes](#19-where-the-code-changes)
20. [Not in Phase 1](#20-not-in-phase-1)
21. [The mockups](#21-the-mockups)

## 1. The change in one page

Today the review tells him what was wrong and replays two engine lines. The new review asks him, lets him answer on the board, and answers every move he tries.

| | Today | New |
| --- | --- | --- |
| First thing he sees | The verdict: "Lost your knight for a pawn" | A question: "How did Bruno punish it?" |
| The board | For viewing only | Live. Any move for either side gets an answer |
| Why a move fails | One sentence and a score, "0.0 → −4.4" | The punishing reply drawn on the board, the pieces it attacks ringed, and what the line costs in words |
| "Why can't I play X?" | Cannot be asked | Play X. The coach shows the reply that punishes it |
| Lines | Two fixed lines, cut short | The same two lines, plus his own, with up to three engine lines from any position |
| What he takes away | A one-line lesson | A named pattern, a habit for the next game, and a recap that picks one thing to watch |
| What the app remembers | Nothing | The pattern of each mistake and how he did on it |

The whole review still takes about three minutes and can be finished with one thumb.

| Duo open, 951 × 669 | Phone, 390 × 844 |
| --- | --- |
| <img src="review-mockups/png/02-lesson-reply-found--duo.png" width="620" alt="Duo open: the punishing reply found, with its two threats drawn on the board"> | <img src="review-mockups/png/02-lesson-reply-found--phone.png" width="230" alt="Phone: the same state"> |

## 2. Where the review stands today

What exists, so the new design builds on it instead of beside it.

- `src/review/analyze.ts` scores every position, with two workers where the device has the cores, looks deeper at the seven costliest moves and keeps three, favouring different lessons. It stores one score per position, and for each moment the engine's best line and the line that punishes the move played.
- `src/review/explain.ts` turns a moment into a title, a sentence about the problem, a sentence about the better move and a one-line lesson. Its `diagnose` already tells about twenty kinds of mistake apart, and `materialSwing` and `tradeWords` already say what a line wins or loses in words.
- `src/review/walkthrough.ts` narrates each step of the two lines.
- `src/components/Review.tsx` shows one mistake at a time with two buttons, "You played" and "Better", a strip of step chips, and Prev / Play / Next. `Board.tsx` draws arrows in two colours and one mark, and takes moves only during a game.
- `src/engine/engine.ts` resolves a search only when it ends. Nothing streams.

What is missing:

1. **He never has to think.** The answer is on screen before the position is.
2. **The board is dead.** The move he wonders about cannot be tried.
3. **The "why" is thin.** One arrow, one sentence, one score. What the punishing move threatens is not drawn, and what the line costs is not stated beside it.
4. **Some explanations name the wrong thing.** A queen fork with a mate threat is filed as "Lost your knight for a pawn". A bishop trade that leaves b2 hanging is filed as "Lost the bishop on e3". [Section 15.8](#158-three-fixes-to-the-explanations) fixes the two commonest cases.
5. **Nothing carries over.** Each game's lessons vanish when the next game starts.
6. **Space.** On the Duo open the result header, graph and footer take a third of the panel, and the bands above and below the board are empty.

## 3. Principles

1. **Think first, then see.** A lesson opens on a question. The answer, the pattern's name and the better move stay off the screen until he answers or asks to be shown.
2. **The board is always live.** A move on the board is the answer to a question, or, once the question is answered, the start of exploring. Either way the coach responds.
3. **Every claim is shown.** A sentence about the position comes with arrows or rings on the board and a line he can step through. A score never appears without words.
4. **One thing at a time.** One question, one line on the board, one button that moves the lesson on.
5. **Name it to keep it.** Each mistake has a pattern with a plain name and one habit.
6. **Quick.** Every question can be skipped with one tap. Nothing is timed and nothing is locked.
7. **The text and the board agree.** As today, every sentence is generated from the same engine line the board replays.

## 4. Structure of the review

### 4.1 Places

The review has three kinds of place, all reached from the top bar.

| Place | What it is | Top bar |
| --- | --- | --- |
| **Lesson 1, 2, 3** | One mistake each, in game order, worked through as questions | Numbered pills, coloured by severity as today |
| **Recap** | What the lessons were and what to take into the next game | A pill with a star |
| **Game** | Every move, the graph and live lines | A button at the right end |

Exploring is not a place. It is what the board and the coach card do when he plays a move of his own, and it can happen in a lesson or in the full game. It always offers a way back to where he left.

```mermaid
flowchart LR
    Result["Result card after the game"] -->|"Review 3 mistakes"| L1["Lesson 1"]
    L1 -->|"Next mistake"| L2["Lesson 2"]
    L2 -->|"Next mistake"| L3["Lesson 3"]
    L3 -->|"Recap"| Recap["Recap"]
    Recap -->|"Rematch or New game"| Out["Next game"]
    L1 <--> Game["Full game"]
    L2 <--> Game
    L3 <--> Game
    Recap <--> Game
```

Rules:

- The review opens on lesson 1. With no mistakes it opens on the recap. While the analysis is still running it opens on the waiting state ([17.1](#171-the-review-is-not-ready)).
- Any pill can be pressed at any time. Lessons do not have to be done in order and none is locked.
- A lesson left half-way keeps its state for as long as the review is open.
- The close button leaves the review for the home screen, as "New game" does today. "Rematch" and "New game" live on the recap.
- The result header of today's review (outcome, rating change, streak) moves to the recap. It was already shown on the result card.

### 4.2 The screen

Every place uses the same five parts.

| Part | Holds | Where |
| --- | --- | --- |
| **Board** | The position, with arrows, rings and marks | Left half in landscape, top in portrait |
| **Dock** | What the board is showing, in words: the advantage bar, a caption, and the trail of moves | Directly under the board, always |
| **Top bar** | Close, the lesson pills, Recap, Game | Top of the right half in landscape, top of the screen in portrait |
| **Coach card** | The question, the coach's reply, the pattern, the two moves, the engine's lines | Right half in landscape, under the dock in portrait |
| **Controls** | One row of buttons that changes with the state | Bottom of the right half in landscape, bottom of the screen in portrait |

In landscape the graph of winning chances sits between the top bar and the card, as today.

Board and dock together are the **stage**: the left page of the Duo. Top bar, graph, card and controls are the coach's page. Nothing crosses the fold.

## 5. A lesson

### 5.1 Three kinds of lesson

The kind decides which questions are asked. It is set when the moment is explained, from values `explain` already computes.

| Kind | When | Questions |
| --- | --- | --- |
| **Punished** | The engine's reply to his move mates or wins material: the "allowed mate" branch of `diagnose`, or `loss >= 1 && loss >= gain` | 1, then 2 |
| **Missed** | He had a mate or could win material and did not: the "missed mate" branch, or `gain >= 1` | 2 only |
| **Quiet** | Everything else: castling, development, king cover, trades, drift | 2 only |

The order of the checks is the order of `diagnose` today: missed mate, allowed mate, material lost, material missed, the rest.

### 5.2 The states of a lesson

```mermaid
stateDiagram-v2
    [*] --> Question1: punished
    [*] --> Question2: missed or quiet
    Question1 --> Question1: a reply that is not strong enough
    Question1 --> Punishment: found or shown
    Punishment --> Question2: Find a better move
    Question2 --> FailedTry: a move that loses something
    FailedTry --> Question2: Try again
    Question2 --> Result: found or shown
    FailedTry --> Result: Show me
    Result --> [*]: Next mistake
```

Exploring can start from Punishment, FailedTry and Result, and returns to the state it started from ([section 6](#6-exploring)).

A thin bar at the top of the card shows the steps: three segments for a punished lesson (question 1, question 2, result), two for the others. Done segments are green, the current one cream.

### 5.3 Question 1: what did it allow?

Asked only in punished lessons. He plays the opponent's move.

Mockup: [01](review-mockups/png/01-lesson-what-it-allowed--duo.png).

| Element | Content |
| --- | --- |
| Board | The position after his move. His move has its arrow under the piece and its mark (`??`, `?`, `?!`) as today. The opponent's pieces can be moved. A green ring around the board shows that it is waiting for him |
| Caption | "**7. Nxe5??** You took the pawn on e5. Bruno has one reply that punishes it." |
| Trail | `Move 7` › `7. Nxe5??` (current) › `7… ?` |
| Card | State label "Your turn · play Bruno's move". The question, from [15.3](#153-questions). The two moves at the foot: his move with "What does it allow?", the better move locked |
| Controls | `Hint` · `Show me` |

What counts as right:

- The first move of `refutationLine`, at once, without asking the engine.
- Any other reply that leaves him within `REPLY_SLACK` points of winning chance of the engine's reply. This needs one live search of the position after the reply.

What happens:

| He plays | Coach | Board |
| --- | --- | --- |
| The engine's reply, or one as strong | State label "Found it". A short line from [15.4](#154-when-a-question-is-answered), then what the move does. Go to **Punishment** | His answer gets a green tick. Threat arrows and rings appear ([9.3](#93-what-a-move-threatens)) |
| The move the opponent played in the game, when it was weaker | "That is what Bruno played, but he had better. Look again." | The move stays until he presses `Try again` or touches the board. Controls: `Show me` · `Try again` |
| Any other move | "Not the strongest. After {move} you would be {standing}." | Same |
| `Hint`, first time | A sentence from [15.5](#155-hints) in a hint box in the card | Nothing |
| `Hint`, second time | "It is a move with this {piece}." | A glowing ring on the piece that moves |
| `Show me` | State label "Here it is", same text as "Found it" without the praise. Go to **Punishment** | The reply is played |

After a second hint the button reads "No more hints" and is disabled. `Show me` is always available.

### 5.4 Punishment: what it cost

The rest of the punishing line, stepped through with the main button.

Mockups: [02](review-mockups/png/02-lesson-reply-found--duo.png), [03](review-mockups/png/03-lesson-what-it-cost--duo.png).

- The main button reads `Next` with the next move beside it in small type ("Next 8. Qe2"). Each press plays one move.
- Each step has a caption from [15.6](#156-captions). A capture shows a small pill on its square with the value of what was taken ("−3").
- At the end of the line the card says what it cost, as a headline from the outcome words in [15.7](#157-outcomes): "A knight for a pawn." The main button becomes `Find a better move` and turns green.
- In landscape the row for the better move at the foot of the card, still unanswered, can be pressed to go to question 2 at once.
- He may play any move of his own at any point. That starts exploring.

The line shown is the engine's. When the opponent found the same reply in the game the card says so ("Bruno found it in the game too"). When the opponent missed it: "Bruno missed it and played {move}."

### 5.5 Question 2: find a better move

Asked in every lesson. He plays his own side.

Mockup: [04](review-mockups/png/04-lesson-find-better--duo.png).

| Element | Content |
| --- | --- |
| Board | The position before his move. The move he played is a faded arrow under the pieces. His pieces can be moved. The green waiting ring is on |
| Caption | "**Move 7** White to move. The faded arrow is the move you played." |
| Trail | `Move 7` (current) › `7. ?` |
| Card | State label "Your turn". The question, from [15.3](#153-questions). At the foot: his move with its outcome, the better move with "Yours to find" |
| Controls | `Hint` · `Show me` |

Every try is judged by the engine, not by comparing it with one stored answer, so any good move counts. How a try is judged is in [13.3](#133-judging-a-move).

| He plays | Coach | Board and controls |
| --- | --- | --- |
| The engine's first choice: the stored better move, or the first move of the search made when the lesson opened | "You found it". Go to **Result** | Blue arrow under the piece, blue tick |
| Another move that loses at most `ACCEPT_LOSS` | "Good move". The caption says "{move} works too. The engine's first choice was {best}." Go to **Result** | Green tick on his move |
| The move he played in the game | "That is the move you played. Look for another." Not counted as a try | The move is taken back at once |
| A move that loses between `ACCEPT_LOSS` and `WEAK_LOSS` | "Close. {move} is playable, but there is better." | Stays until `Try again`. Controls: `Show me` · `Try again` |
| A move that loses more | **FailedTry**: "Not this one", then why, from [15.6](#156-captions) | The reply that punishes it is drawn as a red arrow. An amber `?` marks his move. Controls: `Show me` · `See the line` · `Try again` |
| A move that still wins when there was a forced mate | "That still wins, but there is a mate. Look again." | As for "Close" |

Mockup of a failed try: [05](review-mockups/png/05-lesson-wrong-try--duo.png).

- `Try again` takes the move back. So does touching the board.
- `See the line` starts exploring with his try and the engine's reply already on the trail. `Back to the lesson` returns to the question.
- After two failed tries `Show me` takes the cream colour of the main button. There is no limit on tries.
- Hints work as in question 1: a sentence, then a ring on the piece to move.
- While the engine checks a try the caption reads "**{move}** Checking your move…" and the buttons are disabled. This lasts at most `VERDICT_MS`.

### 5.6 Result

Mockup: [06](review-mockups/png/06-lesson-result--duo.png).

| Element | Content |
| --- | --- |
| Board | The better move played, with its blue arrow and tick |
| Caption | The sentence about the better move, today's `solution`, rewritten as a caption: "**7. O-O** King safe, rook in play." |
| Trail | `Move 7` › `7. O-O` (current) › the rest of the better line |
| Card, top | State label: "You found it", "Good move" or "Here is the move". The pattern: icon, name, skill, and one line saying what happened in this game. The habit, in its own box under "Next time". A few facts as chips ([5.7](#57-facts-under-the-habit)) |
| Card, foot | Both moves, each with its outcome and score. The one whose line is on the board is filled. Pressing one puts its line on the board at its first move |
| Controls | Reset · back · forward · `Next mistake` (or `Recap` after the last lesson) |

From here the board is free: any move starts exploring, and so does pressing forward past the end of the line.

When he opens a lesson he has already finished, it opens here, with a small `Try again` link beside the state label that restarts it from the first question.

### 5.7 Facts under the habit

Shown as chips under the habit, only when true, in this order. A phone shows the first two as one line of small text, and none under 720 px of height.

| Fact | When | Words |
| --- | --- | --- |
| Rushed | He spent under `RUSHED_MS` on the move and had at least a minute left | "Played in 4 seconds" |
| Time trouble | He had under `TIME_TROUBLE_MS` left | "You had 18 seconds left" |
| Seen before | The same pattern is in the lessons of at least two of the last ten reviewed games, this one included | "Forks: 3 of your last 10 games" |
| Also good | The search made when the lesson opened found other moves within `ACCEPT_LOSS` of the best | "Also good: Nbd2, Be3", two moves at most |

Both times come from `MoveRecord.spent` and `MoveRecord.clock`, which every game already stores. The count reads the saved games that have a review of the current version, so it starts appearing after a few games.

### 5.8 How a lesson is scored

Each question ends in one of three results, saved with the game ([section 16](#16-what-is-saved)).

| Result | Meaning |
| --- | --- |
| `clean` | Right on the first try, no hint |
| `helped` | Right after a hint or after a move that was not accepted |
| `shown` | He pressed `Show me` |

Nothing is shown as a score during the lesson. The recap shows the result of question 2 for each lesson as "Found it", "With a hint" or "Shown".

## 6. Exploring

Exploring is how "why can't I play that?" gets answered. He plays a move. The coach judges it, draws the best reply, and lists what the engine would play.

Mockups: [07](review-mockups/png/07-explore--duo.png), and [08](review-mockups/png/08-explore-thinking--duo.png) for the moment before the engine has answered.

### 6.1 How it starts and ends

It starts when he:

- plays a move of his own in a lesson, outside a question, that is not the next move of the line on the board;
- presses `See the line` after a failed try;
- presses forward at the end of the line in a lesson's result, which goes on with the engine's move;
- presses a row in the engine's lines;
- plays a move in the full game that is not the next game move.

It ends when he:

- presses `Back to the lesson` (or `Back to the game`), which restores the line and the step he left;
- presses either of the two moves at the foot of the card, which puts that line on the board;
- opens another lesson, the recap or the full game.

Inside a question the board accepts answers only. Exploring is never needed to finish a lesson.

### 6.2 The line on the board

At any time the board shows one position on one line. A line is a start position, the **anchor**, and a list of moves from it.

| Line | Anchor | Moves | Colour |
| --- | --- | --- | --- |
| **Your move** | The position before his mistake | His move, then `refutationLine` | Red |
| **Better** | The same | `bestLine` | Blue |
| **Your try** | The same, or the game position he left | Whatever he has played | Gold |
| **Game** | The start of the game | The game's moves | Grey |

Rules, which are the whole model:

1. **Stepping.** Back goes one move towards the anchor. Forward goes one move along the line. Pressing a chip in the trail jumps to it. Pressing the anchor chip returns to the anchor.
2. **Following.** If he plays the move that is next on the line, the line simply advances. He is still on that line.
3. **Branching.** If he plays any other move, the moves after the current one are dropped, his move is added, and the line becomes "Your try". The line he left, and the step he left it at, are remembered.
4. **Coming back.** `Back to the lesson` restores the remembered line and step. Pressing one of the two moves at the foot of the card opens that line at its first move.
5. **Going on.** In "Your try", the main button plays the engine's best move for whoever is to move. It reads `Play` with the move beside it ("Play 8… Nxg4"). In a lesson's result the forward button does the same once the line on the board has run out: the engine is asked for that position, its move is played, and the line becomes "Your try". So forward there is only disabled when the game is over on the board.
6. **Stepping back inside his own line** keeps the moves ahead as dim chips until he plays something different.
7. A line ends at checkmate, stalemate, or `MAX_LINE` moves.

There is one "Your try" per lesson and one for the full game, kept while the review is open. Nothing about exploring is saved.

### 6.3 What the coach shows

| Element | Content |
| --- | --- |
| Board | His move has no arrow, only the two highlighted squares as in a game, and a mark with its verdict. The engine's best move for the side to move is drawn as an arrow: red when it is the opponent's, blue when it is his. Threat arrows and rings as in [9.3](#93-what-a-move-threatens) |
| Advantage bar | The score of the position, in words and as a number |
| Caption | The verdict on his move as a sentence, from [15.6](#156-captions): "**8. Ng4?** The knight runs, but **Nxg4** takes it." After the main button plays an engine move, the caption narrates that move instead |
| Trail | "Your try": the moves from the anchor, the current one gold |
| Card | State label "Exploring" with `Back to the lesson` beside it. The verdict as a headline: the move, then a few words in the verdict's colour. Then the engine's lines. In landscape the two moves stay at the foot |
| Controls | Reset · back · `Play {move}` |

### 6.4 The engine's lines

- Up to `LIVE_MULTIPV` rows, best first, under a small heading: "Your best moves here" when it is his move, "Bruno's best replies" when it is the opponent's.
- Each row: the move, the score from Tido's side, and the next four moves in small type.
- The first row has a thin outline in the colour of its arrow on the board.
- Pressing a row plays its first move.
- A small dot and "depth 14" at the right of the heading show how far the engine has looked. The dot is amber while it is still looking and green when done.
- On a phone the heading is dropped and three rows fit.

### 6.5 Verdicts on his own moves

Every move he plays while exploring is judged against the best move in the position he played it from.

| Verdict | When | Mark | Colour | Words after the move |
| --- | --- | --- | --- | --- |
| Best | It is the engine's first choice, or loses under 1 point of winning chance | ✓ | Blue | "best move" |
| Good | Loses at most `ACCEPT_LOSS` | ✓ | Green | "good move" |
| Inaccuracy | Loses at most `WEAK_LOSS` | ?! | Pale blue | "gives up a little" |
| Mistake | Loses at most 15 | ? | Amber | what it loses, such as "loses a pawn" |
| Blunder | Loses more, or allows a mate that was not there | ?? | Red | what it loses, such as "loses the knight" |

When the move was made for the opponent the words are turned round: "best for Bruno", "lets you off".

When a bad move changes nothing because the position was already lost, the words say so, as in the mockup: "still loses the knight". The rule: if the best move in the position he moved from already lost the same material, use "still loses {thing}".

## 7. Full game

Mockup: [09](review-mockups/png/09-full-game--duo.png).

The full game is today's "All moves" with a live board.

| Element | Content |
| --- | --- |
| Board | The position after the selected move, with the two highlighted squares. The engine's best move as an arrow, and threats as in [9.3](#93-what-a-move-threatens) |
| Caption | About the selected move, from [15.6](#156-captions) |
| Trail | "Game": the moves around the selected one |
| Card, landscape | A line with the move count and accuracy. The move list, with a dot on every move of his that lost at least 3 points of winning chance, coloured as today, and a numbered badge on the three lesson moves. Under it the engine's lines for the position |
| Card, portrait | The same line, then the engine's lines. The trail serves as the move list |
| Controls | `Prev` · `Play` · `Next`, as today |

- Pressing a lesson badge, or a numbered dot on the graph, opens that lesson.
- Pressing anywhere else on the graph selects that move, as today.
- Playing a move that is not the next game move starts exploring. `Back to the game` returns to the move he left.
- `Play` steps through the game at today's pace.

The marks on all of his moves come from the scores the review already stores; no extra analysis is needed.

## 8. Recap

Mockups: [10 on the Duo](review-mockups/png/10-recap--duo.png), [10 on a phone](review-mockups/png/10-recap--phone.png).

| Element | Content |
| --- | --- |
| Headline | "Review done", then "You found 2 of the 3 better moves yourself." With none found: "Three to remember." |
| Lessons | One row each: number, pattern name, "Move 7 · Nxe5 let the queen into d4", and how he did. Pressing a row opens the lesson at its result |
| Take this into your next game | One habit in large type, and why it was picked |
| Numbers | Rating before and after with the change, and the streak, as today's header |
| Controls | `New game` · `Rematch` |

Which habit: the pattern that appears most often among this review's lessons. On a tie, the one whose lesson cost the most winning chance. The reason line reads "{Pattern} came up twice today" and, when the count in [5.7](#57-facts-under-the-habit) applies, "and in 4 of your last 10 games".

Layout: in landscape the board shows the final position and the recap fills the card. In portrait the board is not shown. The graph takes its place at the top, the only place a phone shows it.

The recap is reached by the `Recap` pill or the main button of the last lesson. Reaching it with all lessons finished marks the review as done ([section 16](#16-what-is-saved)).

## 9. The board

`Board.tsx` gains a few things to draw and becomes interactive in review. Pieces, squares and colours do not change.

### 9.1 Moving pieces

- The same tap-tap and drag as in a game, through the existing `destinations` and `onMove` props, including the promotion picker.
- In review, `destinations` holds the legal moves of whichever side is to move in the position shown, and is empty when the board is not accepting moves (the waiting state, and while a try is being checked).
- The board always faces his side, as today.

### 9.2 What can be drawn

| Thing | Looks like | Used for |
| --- | --- | --- |
| Move arrow | Today's arrow, under the piece once the move is made | The move of a line: red on "Your move", blue on "Better" |
| Next-move arrow | Today's arrow, above the pieces | The engine's best move while exploring and in the full game; the reply that punishes a failed try |
| Threat arrow | Thinner, same red or blue, stops short of the piece it points at | What the last move threatens |
| Ghost arrow | Today's arrow at half strength, under the pieces | The move he played, during question 2 |
| Ring | A circle round a square, red or blue, with a thin white edge | A piece under threat |
| Glowing ring | The same in amber | The piece a hint points to |
| Mark | Today's round badge in a corner of a square | `??` `?` `?!` on his move, a blue tick on the best move, a green tick on an accepted answer, an amber `?` on a failed try, `#` on a square where mate is threatened |
| Material pill | A small red or green pill at the foot of a square, "−3" | A capture in a lesson line |
| Waiting ring | A 3-pixel green line inside the board's edge | A question is waiting for his move |

Several marks may be on the board at once. A mark moves to the left corner of its square when an arrow ends in the right one.

### 9.3 What a move threatens

After a move in a lesson line or while exploring, the board shows what the side that just moved is about to do, so the words "attacks the knight and threatens mate" can be seen.

A threat is drawn for:

1. **A piece the line goes on to take.** Each enemy piece that the side that just moved captures within its next two moves of the line on the board, or of the engine's line while exploring, and that is attacked now. The arrow runs from the piece that will capture to the piece it will take.
2. **Mate in one.** If the side that just moved could mate at once were it to move again, an arrow to the square where the mating piece would land, with a `#` mark. Found by giving that side a second move in a copy of the position. Skipped when the move gave check.

At most two arrows, mate first, then the most valuable piece. Each target square gets a ring. Red when the threats are against him, blue when they are his.

Only threats that the line cashes in are drawn, so the picture never shows more than the words say.

### 9.4 What is never drawn

- No arrow or ring that would give away the answer to an open question. During question 1 and question 2 only his own move (or its ghost) is marked.
- Never more than one next-move arrow.
- No engine arrow while the engine has looked less than `VERDICT_DEPTH` deep.

## 10. The dock: bar, caption and trail

Three rows under the board, always in this order.

### 10.1 Advantage bar

A thin bar with words and a number at its right.

- The bar is his share of the winning chances, from `winPercent` of the score from his side, filled from the left in the colour of his pieces. The rest is the colour of the opponent's. A small tick marks the middle.
- The words come from the table in [15.1](#151-how-the-position-stands). The number is `formatScore` as today.
- While the engine has not answered: the bar keeps its last width with a shimmer and the words read "Thinking…".
- On the two stored lines of a lesson no search runs, so the score is the stored one: `before` at the anchor and along the better line, `after` from his move on along the punishing line. Anywhere else it is the engine's for the position shown.
- Width changes over 300 ms.

### 10.2 Caption

One or two lines saying what the board is showing.

- It starts with the move in bold, with its number and mark: "**7… Qd4!**".
- Then one or two short sentences that name pieces and squares.
- At most two lines on a phone: 110 characters. Longer text is a bug in the template, not something to truncate at random, though the element clamps to two lines as a safeguard.
- It changes on every step, and it is the one element screen readers announce.

The caption carries what is on the board. The card carries the lesson. They never say the same sentence.

### 10.3 Trail

The line on the board as a row of chips.

- First a label naming the line, in the line's colour: "Your move", "Better", "Your try", "Game".
- Then the anchor chip, with a small return arrow: "Move 7". Pressing it goes to the anchor.
- Then one chip per move, with move numbers as today ("7. Nxe5", "7… Qd4"), and the mark of his move.
- Moves already on the board are bright. The current one is filled in the line's colour. Moves ahead are dim.
- While a question is open, the move being asked for is a dim chip with a question mark: "7… ?".
- The label and the anchor stay where they are. When the moves are too many for the rest of the row they scroll sideways beside them, and the current chip is kept in view.
- The row fades at an end only when there are more moves beyond it.
- A lesson's punishing line, his move and three more, fits on the Duo open without scrolling. A phone shows the last three moves.

## 11. Layouts

The same markup in every layout. Only the grid changes. The mockup stylesheet, [review-mockups/mock.css](review-mockups/mock.css), sections 3 to 14, is a working reference for all of it.

### 11.1 Sizes

Measured from the mockups.

| Screen | Board | Dock | Coach card | Controls |
| --- | --- | --- | --- | --- |
| **Duo open**, 951 × 669 | 448 | 124 | 452 × 493 | 46 |
| **Phone**, 390 × 844 with a 47 px status bar and 34 px home bar | 390 | 100 | 366 × 159 | 48 |
| **Desktop**, 1440 × 900 | 704 | 132 | 432 × 633 | 48 |
| Duo closed, 466 × 678 | 320 | 100 | 442 × 136 | 48 |
| Duo upright, 669 × 951 | 491 | 100 | 645 × 238 | 48 |
| Laptop, 1280 × 720 | 520 | 132 | 384 × 502 | 48 |
| Narrow phone, 360 × 640 | 282 | 100 | 336 × 136 | 48 |
| Phone on its side, 844 × 390 | 304 | 56 | 398 × 272, scrolls | 40 |

### 11.2 Duo open and other landscape screens under 1100 px wide

<img src="review-mockups/png/06-lesson-result--duo.png" width="620" alt="Duo open: the result of a lesson">

- Two equal columns, as in the rest of the app, so the fold falls in the gap.
- Left column: the stage, centred. The board is as wide as the column allows: `min(50vw - 24px, 100dvh - 24px - dock)`, rounded down to a multiple of 8. On the Duo that is 448, the same as today. The dock uses the band under the board that is empty today, so the board does not shrink.
- Right column, top to bottom: top bar 38, graph 44, card, controls 46, with 8 px between.
- The card is a surface with 14 px padding. Its text starts at the top. The two moves are pinned to its foot, so the main button and the two moves never move when the text above changes.
- Buttons in the controls are 46 high. The three step buttons are 46 wide.

### 11.3 Phone, and any portrait screen

<img src="review-mockups/png/06-lesson-result--phone.png" width="230" alt="Phone: the result of a lesson"> <img src="review-mockups/png/04-lesson-find-better--phone.png" width="230" alt="Phone: question 2 with a hint"> <img src="review-mockups/png/07-explore--phone.png" width="230" alt="Phone: exploring">

- One column: top bar 36, board, dock 100, card, controls 48.
- The board is the full width of the screen, edge to edge with square corners as in a game, unless the screen is too short: `min(100vw, 100dvh - rest - safe areas)`, with `rest` 364, or 350 under 720 px of height, or 452 from 600 px of width.
- The card has no surface of its own, as today's mistake card has none in portrait. A hairline separates it from the dock.
- What the card gives up on a phone, in this order of importance:
  - The step bar and the line "Mistake 1 of 3 · Move 7" are not shown. The top bar already says which mistake it is.
  - While a question is open the two moves are not shown.
  - In the result the two moves sit side by side, like today's two line buttons. The pattern's name moves up beside the state label, its description is dropped, and the habit is plain green text. The facts are one line of small text, and are not shown under 720 px of height.
  - A hint takes the place of the line above the question. Under 720 px of height it takes the place of the line under it too.
  - While exploring, the engine's lines have no heading and the verdict is one line. The verdict line needs a card of 159 px. A shorter card does not show it, because three engine lines come first and the caption and the mark on the board already carry the verdict. The card is shorter wherever the height of the screen, not its width, decides the size of the board: 150 px, or 136 under 720 px of height.
- The graph is shown only on the recap.
- In the top bar the Recap pill is a star without a label under 430 px of width.
- Under 380 px of width the words are one step smaller, so that a sentence takes as many lines as it does at 390 and the lengths set in [10.2](#102-caption) and [15.4](#154-when-a-question-is-answered) still hold: the caption 13 px on 18, the card's text 13, its headline 17.5, a hint 12.5.

### 11.4 Desktop, from 1100 px wide

<img src="review-mockups/png/07-explore--desktop.png" width="620" alt="Desktop: exploring">

- Board and dock in one column, the panel in a second of `clamp(380px, 30vw, 440px)`, centred with 40 px between, as today.
- The board is `min(100dvh - 64px - dock, 100vw - panel - 112px)`. It is smaller than today's by the height of the dock: 704 instead of 832 at 1440 × 900. That is the price of keeping the caption under the board on every screen.
- The graph is taller, `clamp(60px, 9vh, 110px)`, and 44 under 760 px of height.
- Hovering a row of engine lines previews its first move as an arrow. Hovering a chip in the trail does nothing.

### 11.5 Short screens

- **Under 760 px of height in landscape** (the Duo open, small laptops): tighter padding and gaps, as today's review does.
- **Under 540 px of height in landscape** (a phone on its side): the dock keeps the bar and one line of caption. The trail, the graph, the step bar and the two moves during a question are not shown. The card may scroll. This layout has to work, not to be pretty.

### 11.6 Rules that hold everywhere

- The page never scrolls. Only the move list, the engine's lines and, on a phone on its side, the card may scroll inside themselves.
- Nothing is wider or taller than the screen, and on the Duo open nothing crosses the middle.
- Every button is at least 44 px in its smaller dimension, except chips in the trail (28 high on a phone, 30 on the Duo open, 32 on a desktop) and rows of engine lines on a phone (30), which are at least 44 wide.
- Switching between states never moves the board, the dock or the controls.
- All sizes react to the screen alone. Folding, unfolding or turning the device in the middle of a lesson keeps the lesson where it was.

## 12. Touch, mouse and keys

| Action | Touch | Mouse | Keys |
| --- | --- | --- | --- |
| Play a move | Tap a piece then a square, or drag | The same | |
| Take back a failed try | Tap the board, or `Try again` | The same | `Backspace` |
| Step forward or back | The buttons, or swipe left or right on the caption or on the card's text | The buttons | `→` `←` |
| Back to the anchor | The reset button, or the anchor chip | The same | `Home` |
| Jump to a move | Tap its chip | Click its chip | |
| Main button | Tap | Click | `Space` or `Enter` |
| Hint | Tap | Click | `H` |
| Show me | Tap | Click | `S` |
| Open a lesson | Its pill, or its dot on the graph | The same | `1` `2` `3` |
| Recap, full game | Their buttons | The same | `R`, `G` |
| Back to the lesson | `Back to the lesson` | The same | `Esc` |

- A swipe is at least 40 px sideways with less than 30 px of vertical travel, finished within half a second. It is not recognised on the board, where a sideways drag is a move, nor on the trail or the move list, which scroll.
- Keys do nothing while a modifier is held, as today.
- Moves make today's sounds. Finding an answer plays a short rising pair of bells, quieter than the win sound. A failed try plays one low knock. Both obey the sound setting.
- Motion: arrows and rings fade in over 180 ms as arrows do today. The reply that punishes a failed try appears 250 ms after his piece lands, so the two are seen one after the other. Text in the card cross-fades over 160 ms. The existing reduced-motion rule covers all of it.

## 13. The engine while reviewing

### 13.1 One engine, used lightly

- Reviewing uses the engine the app already has, the one created in `App.tsx`. No extra worker is started. The post-game analysis has finished before any of this runs.
- Every search has a limit in depth and in time. Nothing runs without a limit, and nothing runs while he is only reading.
- Searches stop when the page is hidden and when the review is closed.

### 13.2 When the engine runs

| When | Search | Why |
| --- | --- | --- |
| A lesson opens | The position before his move, `LIVE_MULTIPV` lines | Fresh scores to judge tries against, and to know whether several moves are good |
| He tries a reply in question 1 that is not the stored one | The position after the reply, one line | Is it as strong? |
| He tries a move in question 2 that is not the stored best | The position after the move, one line | How much does it lose, and what punishes it? |
| The board shows a new position while exploring or in the full game | That position, `LIVE_MULTIPV` lines | Verdict, arrow and lines |

Nothing is searched for the positions of the two stored lines while he steps through them in a lesson: their moves and scores are already known. The first search there happens when he leaves the line or, in the result, goes past its end.

Nothing is searched while `Play` runs through the full game. The search starts when it stops.

### 13.3 Judging a move

To judge a move from position P:

1. `best` is the score of the best move in P: from the search of P if one has finished, else the stored one (`before` for a lesson's position, the review's score for a game position).
2. `after` is the score after his move, from a search of the new position, turned round to his side.
3. `loss = winPercent(best) - winPercent(after)`, never below zero. Both from the side that moved.
4. If the move is the first move of the best line in P, stored or searched, it is "Best" whatever the numbers say.
5. Otherwise the verdict follows the table in [6.5](#65-verdicts-on-his-own-moves).
6. The reply that punishes it is the first move of the search of the new position, and the rest of that line is what the words are built from.

The verdict is shown once the search of the new position has reached `VERDICT_DEPTH`, or after `VERDICT_MS`, whichever comes first. Before that the move is "checking…". If a deeper result changes the verdict, it is replaced in place.

### 13.4 Streaming

`Engine.search` gains an optional callback that receives the lines found so far each time a depth completes. Everything else about the engine class stays, including the restart after a crash.

A small controller sits between the engine and the screen:

- **Latest wins.** Asking for a new position stops the running search and drops any that is queued.
- **Debounce.** A search starts `LIVE_DEBOUNCE_MS` after the board last changed, so stepping quickly through a line starts none.
- **Cache.** Results are kept by position, up to `CACHE` of them, deepest first. Going back to a position shows its result at once.
- **Throttle.** The screen is updated at most once every `UPDATE_MS` per search, and always once more when the search ends.
- **Steady rows.** While a search runs the rows of engine lines keep their order and only their contents change. They are sorted once, when the search ends.

### 13.5 Keeping the screen smooth

The engine runs in its worker, so the risk is on the main thread.

- Parsing a line of engine output and turning a line of moves into SAN happens at most once per `UPDATE_MS`, for at most three lines of six moves.
- Threats, rings and the material pill are worked out once per position and remembered.
- `Board` stays memoised. Its arrows, rings and marks are passed as values that only change identity when their content changes, so an engine update that changes no arrow does not redraw the board.
- A piece in the middle of a drag is never interrupted by an engine update.
- Stepping with the buttons moves the pieces at once. The words may follow a frame later.

## 14. Numbers in one place

| Name | Value | Meaning |
| --- | --- | --- |
| `ACCEPT_LOSS` | 4 | Question 2 accepts a move that loses at most this many points of winning chance |
| `WEAK_LOSS` | 8 | Up to here a move is "playable, but there is better" |
| `REPLY_SLACK` | 5 | Question 1 accepts a reply this close to the engine's |
| `VERDICT_DEPTH` | 10 | A verdict is shown at this depth… |
| `VERDICT_MS` | 600 | …or after this long |
| `LIVE_DEPTH` | 16 | A live search stops at this depth… |
| `LIVE_MS` | 1500, or 1200 where the main pointer is a finger | …or after this long |
| `LIVE_MULTIPV` | 3 | Lines per live search |
| `LIVE_DEBOUNCE_MS` | 120 | Wait after the board changes before searching |
| `UPDATE_MS` | 150 | Least time between screen updates from one search |
| `CACHE` | 300 | Positions whose results are kept |
| `MAX_LINE` | 80 | Longest line while exploring, in moves |
| `RUSHED_MS` | 5000 | A move played faster than this, with a minute or more left, was rushed |
| `TIME_TROUBLE_MS` | 30 000 | Less than this on the clock is time trouble |
| Mark thresholds | 3, 8, 15 | Points of winning chance for `?!`, `?`, `??` on his moves in the full game. 8 and 15 are today's `tagFor` |

"Points of winning chance" are differences of `winPercent`, as the analysis uses today.

## 15. Words

The coach's voice: second person, present tense, short. It names the opponent ("Bruno"), and pieces with their squares ("the knight on e5"). No engine words: not "eval", "centipawns", "line", "depth" or "PV" in a sentence. No "just", "simply" or "obviously". Praise is two or three words. No exclamation marks except as chess marks.

Every template is filled from an engine line. `{…}` are values; `[…]` is optional.

### 15.1 How the position stands

Beside the advantage bar and in sentences. From the score on his side.

| Score | Words |
| --- | --- |
| Within 0.3 of zero | "Even" |
| Up to 1.0 | "You're slightly better" · "{Opponent} is slightly better" |
| Up to 3.0 | "You're better" · "{Opponent} is better" |
| Beyond | "You're winning" · "{Opponent} is winning" |
| Mate for him | "You mate in {n}" |
| Mate against him | "{Opponent} mates in {n}" |
| The game is over | "Checkmate" · "Stalemate" |

### 15.2 State labels

The small coloured label at the top of the card.

| State | Label | Colour |
| --- | --- | --- |
| Question 1 | "Your turn · play {Opponent}'s move" | Green |
| Question 2 | "Your turn" | Green |
| Answered right | "Found it" · "You found it" · "Good move", with a tick | Green |
| Shown | "Here it is" · "Here is the move" | Blue |
| Not accepted | "Not the strongest" · "Close" · "Not this one" | Amber |
| End of the punishing line | "What it cost" | Amber |
| Exploring | "Exploring", with a compass | Gold |
| Waiting for the review | "Reviewing your game" | Grey |

### 15.3 Questions

Each has a line above, the question, and a line below.

| Case | Above | Question | Below |
| --- | --- | --- | --- |
| Question 1, the opponent found the reply | "You played **{move}**[ and won a {piece}]." | "How did {Opponent} punish it?" | "Move a {black/white} piece on the board." |
| Question 1, the opponent missed it | "You played **{move}**. {Opponent} answered {actual}." | "{Opponent} missed the best reply. Can you find it?" | The same |
| Question 2, punished or quiet | "Take it back." or, with no question 1, "You played **{move}**." | "Find a better move than {played}." | "Play it on the board.[ More than one move works here.]" |
| Question 2, material missed | "You played **{move}**." | "There was something much stronger. Find it." | "Play it on the board." |
| Question 2, mate in one missed | The same | "There was a checkmate here. Find it." | The same |
| Question 2, longer mate missed | The same | "There was a forced mate here. Find the first move." | The same |
| He was already losing badly (under 25 in 100 before the move) | Add: "You were already behind here." | | |

"More than one move works here" appears when the search of the position finds at least two moves within `ACCEPT_LOSS` of the best.

### 15.4 When a question is answered

Question 1, headline by what the reply does:

| The reply | Headline |
| --- | --- |
| Attacks two things | "That's the fork." |
| Takes a piece | "That wins the {piece}." |
| Is checkmate | "That's checkmate." |
| Starts a forced mate | "That starts a forced mate." |
| Is a check | "That check hurts." |
| Anything else | "That's the move." |

Under it: what the reply does, from the pattern's line in [15.9](#159-patterns-and-habits), then "{Opponent} found it in the game too." or "{Opponent} missed it and played {actual}.", then "Step through to see what it cost."

At the end of the punishing line the headline is the outcome of his move with a full stop: "A knight for a pawn.", "Checkmate.", "A pawn." Under it one sentence built from the line, of at most 100 characters so that it takes two lines on a phone. Then the invitation to explore, which fits one line: "You can try any other defence on the board." Without "other" when the punishing line holds no move of his.

Question 2 has no headline of its own: the result opens with the pattern.

### 15.5 Hints

First hint, question 1, by what the reply does:

| The reply | Hint |
| --- | --- |
| Attacks two things | "Look for one move that attacks two things." |
| Takes the piece he just moved | "Is the piece you just moved safe?" |
| Takes another piece | "Something of yours is no longer protected. What?" |
| Mates or starts a mate | "Look at the checks." |
| Anything else | "Look at checks and captures." |

First hint, question 2, by what the better move does. The cases are the branches of today's `strength`:

| The better move | Hint |
| --- | --- |
| Castles | "What has your king not done yet?" |
| Moves an attacked piece away | "One of your pieces is under attack. Which?" |
| Protects a piece | "Something of yours needs a guard." |
| Takes back | "Something was just taken." |
| Takes a free piece | "One of their pieces has no guard." |
| Forks | "Look for a move that attacks two things." |
| Wins material by force | "Look at checks and captures." |
| Mates | "Look at the checks." |
| Gives check | "Is there a check that helps?" |
| Attacks something | "Can you attack something and gain time?" |
| Develops a piece | "Which piece has not moved yet?" |
| Takes the centre | "Think about the centre." |
| Brings the king out in an endgame | "Your king can fight now." |
| Anything else | "Which of your pieces is doing the least?" |

When his move took something that was not safe to take, the hint starts with "The {piece} on {square} is not going anywhere." as in the mockup.

Second hint, both questions: "It is a move with this {piece}." and the ring.

### 15.6 Captions

All start with the move in bold.

**A step of a lesson line.** Today's `narrate`, extended. The first that fits:

| Step | Caption |
| --- | --- |
| His move, question 1 open | "**{move}** You {took the {piece} on {square} / played {move}}. {Opponent} has one reply that punishes it." |
| The punishing reply, attacking two things | "**{move}** One move, two threats: {targets}. You can only stop one." |
| The punishing reply, taking a piece | "**{move}** {Opponent} takes the {piece}[, and nothing takes back]." |
| The punishing reply, other | "**{move}** {what it threatens, from 9.3}." |
| A defence that does not help | "**{move}** You stop {one threat}, but {the other} still falls." |
| A capture by the opponent | "**{move}** {Opponent} takes the {piece}." |
| A capture by him | "**{move}** You take the {piece}." |
| A check | "**{move}** Check." |
| Checkmate | "**{move}** Checkmate." |
| The last step of the punishing line | Add: "You are {outcome}." |
| The better move | "**{move}** {what it does}." from today's `solution` |
| A later step of the better line | As the captures and checks above, else "**{move}** {Opponent} continues." · "**{move}** You continue." |

**Question 2 open:** "**Move {n}** {White/Black} to move. The faded arrow is the move you played."

**A move of his own**, as a failed try or while exploring. Built by the same code as the review's explanations, applied to his move and the engine's reply to it ([15.8](#158-three-fixes-to-the-explanations)). The first that fits:

| His move | Caption |
| --- | --- |
| Allows mate in one | "**{move}** allows {reply}, which is checkmate." |
| Allows a forced mate | "**{move}** allows {reply}, and mate follows in {n}." |
| Puts a piece where it is taken | "**{move}** puts the {piece} where {reply} takes it[ for free]." |
| Takes something and loses more | "**{move}** takes a {piece}, but after {reply} you are {words} down." |
| Moves the guard of a piece | "**{move}** takes the guard away from the {piece} on {square}. {reply} wins it." |
| Leaves an attacked piece | "**{move}** leaves the {piece} on {square} under attack. {reply} takes it." |
| Allows a fork | "**{move}** allows {reply}, which hits {targets} at once." |
| Loses material another way | "**{move}** allows {reply}, and what follows costs you {words}." |
| Loses no material | "**{move}** gives up a little. {Opponent}'s best answer is {reply}." |
| Good | "**{move}** works too. The engine's first choice was {best}." |
| Best | "**{move}** is the engine's first choice." |
| Changes nothing in a lost position | "**{move}** {short reason}, but {reply} {what still happens}." |

**A move the main button played while exploring:** as a step of a lesson line.

**A game move in the full game:**

| Move | Caption |
| --- | --- |
| His, a lesson | "**{move}** Mistake {n}. Open the lesson to work through it." |
| His, marked | "**{move}** {gives up a little / loses ground}. The engine preferred {best}." |
| His, unmarked | "**{move}**" and what the move does if it takes, checks or castles |
| The opponent's | "**{move}** {Opponent} {takes the {piece} / gives check / castles / plays {move}}[ and attacks the {piece} on {square}]." |

**While the engine checks a move:** "**{move}** Checking your move…"

### 15.7 Outcomes

The few words beside each of the two moves, and the headline at the end of the punishing line.

| Line | Case | Words |
| --- | --- | --- |
| His move | Mate follows | "Mated in {n}" · "Checkmate" |
| | Material lost | "Down {trade}" with today's `tradeWords`: "Down a knight for a pawn" |
| | He had a mate and lost it | "The mate is gone" |
| | He was winning and is not | "The win is gone" |
| | Otherwise | How the position stands after it |
| Better move | Mate | "Mate in {n}" · "Checkmate" |
| | Material won | "Wins {trade}" |
| | Even | "Even game" |
| | Otherwise | How the position stands, and, when he is losing either way, "Still behind, but less" |

### 15.8 Three fixes to the explanations

The questions are only as good as the explanations. Three changes to `src/review/explain.ts` belong to this phase.

1. **Any move, not only the game's.** `diagnose` takes a position, a move and the engine's reply line, and works for a move he tries as it does for the move he played. The review's own explanation becomes one caller. This is what makes failed tries and exploring speak the same language as the lessons.
2. **A mate threat counts as a target.** When the reply attacks one loose piece and also threatens mate in one, it is a fork: "One move, two threats: the knight on e5 and mate on f2." Today this case falls through to "Lost your knight for a pawn". The mate threat is found as in [9.3](#93-what-a-move-threatens).
3. **The capture that matters.** When the reply's first capture is taken back evenly and the loss comes later, the pattern is decided by the first capture that is not taken back. In the sample game 9. Be3 Bxe3 10. fxe3 Qxb2 is "Removed the guard" of b2, not "Lost the bishop on e3".

### 15.9 Patterns and habits

Each moment gets one pattern. The branch of `diagnose` that fires today decides which. The habit is today's `lesson`, reworded in a few places to read as something to do.

| Pattern | Skill | Icon | Kind | What happened, in this game | Habit |
| --- | --- | --- | --- | --- | --- |
| Walked into mate | Seeing their threats | Eye | Punished | "{reply} was checkmate." · "{reply} started a forced mate." | Before you move, look at every check they get. |
| Fork | Seeing their threats | Fork | Punished | "One move attacked two things: {targets}." | Before you move, ask where their {piece} could hit two things at once. |
| Missed their tactic | Seeing their threats | Eye | Punished | "{reply} started a sequence that won {trade}." | Follow their checks and captures one move further than feels needed. |
| Allowed a strong check | Seeing their threats | Eye | Quiet | "{reply} came with check and took over." | Before you move, look at every check they get. |
| Piece chased off | Seeing their threats | Eye | Quiet | "{reply} hit your {targets} and gained time." | Before you pick a square, check what can chase you off it. |
| Hung a piece | Piece safety | Shield | Punished | "The {piece} could simply be taken on {square}." | Before you let go of a piece, count who attacks its square and who defends it. |
| Took a defended piece | Piece safety | Shield | Punished | "You took a {piece}, and taking back cost you {trade}." | Before you capture, count what takes back. |
| Removed the guard | Piece safety | Shield | Punished | "Your {piece} was guarding the {target} on {square}." | Before you move a piece, check what it protects. |
| Ignored a threat | Piece safety | Shield | Punished | "The {target} on {square} was already under attack." | After each of their moves, ask what it attacks. |
| Opened a line | Piece safety | Shield | Punished | "Your move opened the way to the {target} on {square}." | Before you move a piece, look at what stood behind it. |
| Missed mate | Taking your chances | Target | Missed | "{best} was checkmate." · "{best} forced mate in {n}." | When their king is short of squares, try every check first. |
| Did not take back | Taking your chances | Target | Missed | "{Opponent} had just taken on {square}, and you could take back." | When something is taken, look at the recapture first. |
| Missed a free piece | Taking your chances | Target | Missed | "The {piece} on {square} was there to be taken." | Start every turn by looking for pieces nobody defends. |
| Missed a fork | Taking your chances | Fork | Missed | "{best} attacked two things: {targets}." | Spot their loose pieces, then look for a move that hits two. |
| Missed a tactic | Taking your chances | Target | Missed | "{best} won {trade} by force." | Look at checks, captures and threats before quiet moves. |
| King left in the middle | King safety | Tower | Quiet | "Your king stayed in the centre while lines were opening." | If you can castle and nothing is hanging, castle. |
| Opened the king's cover | King safety | Tower | Quiet | "{move} moved a pawn that sheltered your king." | Leave the pawns in front of your king where they are. |
| Fell behind in development | Opening play | Arrow up | Quiet | "Your {piece} on {square} had still not moved." | In the opening, bring out a new piece with each move. |
| Lost ground in the opening | Opening play | Arrow up | Quiet | "{reply} gave {Opponent} the easier game." | With no tactics around, improve your least active piece. |
| Traded too soon | Planning | Compass | Quiet | "Taking on {square} helped {Opponent} more than you." | Before you capture, ask who gains from the trade. |
| Let the position drift | Planning | Compass | Quiet | "{reply} improved {Opponent}'s position for free." | With no tactics around, improve your least active piece. |
| Slipped in the endgame | Endgames | King | Quiet | The same | In endgames, bring the king out and push passed pawns. |

Seven skills, twenty-two patterns. The skill is shown in small type beside the pattern's name and is what later phases group by.

Icons are line drawings in the style of `Icon.tsx`. The fork and the shield are in the mockups' `build.mjs`.

## 16. What is saved

Everything stays in `localStorage` under `chess.v1`, as today.

### 16.1 The review

`REVIEW_VERSION` goes from 2 to 3. As today, a saved review of an older version is dropped when the app loads and the game is analysed again the first time it is opened.

`Moment` gains:

| Field | Type | Holds |
| --- | --- | --- |
| `kind` | `'punished' \| 'missed' \| 'quiet'` | Which questions the lesson asks |
| `pattern` | One of the twenty-two ids | The pattern |
| `happened` | `string` | The pattern's line for this game, filled in |
| `playedOutcome` | `string` | The words beside his move |
| `betterOutcome` | `string` | The words beside the better move |

`title`, `problem`, `solution`, `lesson`, the two lines and the two scores stay as they are. `lesson` is the habit.

Hints, questions, captions and threats are not saved. They are worked out from the moment and the position when shown, so their wording can improve without analysing games again.

### 16.2 How he did

`GameRecord` gains:

| Field | Type | Holds |
| --- | --- | --- |
| `lessons` | One entry per moment, or none | For each question asked: `'clean'`, `'helped'` or `'shown'`. The number of tries and of hints. The time it was finished |
| `reviewed` | A time, or none | When the recap was first reached with every lesson finished |

```ts
type Answer = 'clean' | 'helped' | 'shown';

interface LessonResult {
  /** Question 1, where it was asked. */
  reply?: Answer;
  /** Question 2. */
  better: Answer;
  tries: number;
  hints: number;
  /** When question 2 ended. */
  at: number;
}
```

- A lesson's entry is written when its question 2 ends. Doing the lesson again does not overwrite the first entry.
- Leaving a lesson half-way writes nothing.
- These two fields and `Moment.pattern` are all that Phase 2 needs to build its cards.

### 16.3 Size

A game with its review is about 12 KB today. The new fields add under 1 KB. Forty games stay far below the limit.

## 17. States and edge cases

### 17.1 The review is not ready

Mockup: [11](review-mockups/png/11-review-being-prepared--duo.png).

- The card shows "Reviewing your game", the headline "Finding the three moments that mattered", a progress bar driven by today's progress value, and three steps: reading the positions, looking deeper at the costliest moves, working out why each failed. The steps follow the progress value: the first until the scan is done, the second during the deep pass. A phone does not show the steps still to come, and under 720 px of height it shows only the one in progress.
- The board shows the final position and can be stepped through with `Prev`, `Replay` and `Next`. It does not accept moves, because the engine is busy.
- The top bar shows the close button, "Review · 64%" and `Game`.
- When the review arrives the screen moves to lesson 1 by itself if he is still on the final position, as today. If he has stepped away, a green `Start the review` button replaces `Next`.
- If the analysis fails: "The analysis stopped before it finished." and `Try again`, as today. The game can still be stepped through.

### 17.2 Fewer than three lessons

- **None.** The review opens on the recap: "Nothing to criticise. Every move you made matched the engine's first choice." No habit box. The full game is one press away.
- **One or two.** The top bar shows as many pills. The recap's headline counts what there is.

### 17.3 Lessons

| Case | What happens |
| --- | --- |
| His mistake was the last move of the game | There is no reply from the game. Question 1 uses the wording for a reply the opponent missed, without the sentence about what was played |
| The punishing line has one move | After question 1 the line is already at its end: the card goes straight to "What it cost" |
| The better line has one move | The forward button is disabled after it. He can explore from there |
| Every move loses | Question 2 still accepts the moves within `ACCEPT_LOSS` of the best. The line above the question adds "You were already behind here." and the better move's outcome reads "Still behind, but less" |
| Only one legal move | There is nothing to find. The lesson opens on the result |
| The better move is a promotion or castling | The promotion picker appears as in a game. Castling is played by moving the king two squares, as in a game |
| He under-promotes in a try | Judged like any move |
| A try repeats the game move | Not counted, said plainly |
| The engine's reply and the stored one differ by the time he answers | The stored reply is always accepted. Others are judged live |
| He answers faster than the engine | The move stays, "Checking your move…", for at most `VERDICT_MS` |

### 17.4 Exploring

| Case | What happens |
| --- | --- |
| Checkmate or stalemate on the board | The bar reads "Checkmate" or "Stalemate". No engine lines: "The game ends here." The main button is disabled |
| He moves again before the verdict arrives | The earlier verdict is dropped. Only the latest move is judged, against its own position |
| The line reaches `MAX_LINE` | "That is as far as this line goes." The board stops accepting moves; back and reset work |
| The engine stops answering | The engine class restarts it once, as it does today. If that fails: "The engine stopped." and `Try again` in the card. Stepping through stored lines keeps working |
| The page is hidden | The search stops. It starts again for the position shown when the page returns |

### 17.5 Everything else

| Case | What happens |
| --- | --- |
| The device is folded, unfolded or turned | The layout changes. The lesson, the line and the step do not |
| A drag is in progress when the layout changes | The piece returns to its square, as it does today when a position changes under a drag |
| A saved game from before this version | Analysed again on first opening, about five seconds, as happened for version 2 |
| Storage is full or blocked | Results are not saved; the review works, as the app does today |
| He opens an old game | The review opens on lesson 1. Finished lessons open on their result |
| Sound is off | No sounds |
| Reduced motion | No fades or slides beyond 1 ms, by the existing rule |

## 18. Acceptance criteria

Each can be checked by a unit test, by the smoke run, or by hand as noted. The sample game is in [review-mockups/sample-game.json](review-mockups/sample-game.json); its lesson 1 is the position `r1bqk2r/1pp2ppp/p1p2n2/2b1p3/4P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 1 7`, where Tido played 7. Nxe5.

### Flow

1. Opening the review of a game with three mistakes shows lesson 1 at its first question. For a punished lesson that is question 1.
2. While a question is open, the page text contains neither the better move, nor the reply that punishes his move, nor the pattern's name, and the board shows no arrow other than his own move or its ghost.
3. A punished lesson can be finished with these presses alone: `Show me`, the main button until it reads `Find a better move`, that button, `Show me`, `Next mistake`. A missed or quiet lesson with `Show me`, `Next mistake`.
4. After the last lesson the main button reads `Recap` and opens the recap.
5. Every lesson pill, `Recap` and `Game` can be pressed from any state, and returning to a lesson finds it in the state it was left.
6. With the analysis still running, the waiting state shows, the board takes no moves, and lesson 1 opens by itself when the review arrives.
7. A game with no mistakes opens on the recap, with the sentence of [17.2](#172-fewer-than-three-lessons).

### Questions

8. In the sample's lesson 1, question 1: playing 7… Qd4 is accepted at once; 7… Bxf2+ and 7… Qe7 are not.
9. After question 1 is answered, the board shows two thin red arrows from d4, to e5 and to f2, rings on e5 and f2, and a `#` mark on f2. The caption names the knight on e5 and mate on f2.
10. In question 2 of the same lesson: 7. O-O gives "You found it". 7. Nbd2 and 7. Be3 are accepted too, as "Good move" or "You found it". 7. d4 gives "Not this one" with an arrow for exd4. 7. Nxe5 gives "That is the move you played" and is not counted as a try.
11. A move in question 2 is accepted exactly when it loses at most `ACCEPT_LOSS` against the best move, whatever the stored best move is.
12. The first press of `Hint` shows a sentence and draws nothing. The second rings the piece that moves. Neither plays a move. `Show me` is enabled throughout.
13. `Try again`, or a touch on the board, takes a failed try back and leaves the question open.
14. A question answered right on the first try without a hint is saved as `clean`, after a hint or an unaccepted move as `helped`, after `Show me` as `shown`.

### Exploring

15. Outside a question, any legal move for the side to move can be played, for either colour.
16. From the position after 7. Nxe5 Qd4 in the sample, playing 8. Ng4 shows, within a second on a desktop: a verdict that is neither Best nor Good, an arrow for 8… Nxg4, and at least two engine lines of which the first starts with Nxg4.
17. Playing the move that is next on the line advances the line and does not start exploring. Playing any other move does.
18. `Back to the lesson` restores the line and the step he left. `Back to the game` does the same in the full game.
19. Pressing either of the two moves at the foot of the card puts that line on the board at its first move, from any state outside a question.
20. In "Your try" the main button plays the first move of the first engine line, for either side, and its label names that move.
21. The reset button and the anchor chip show the anchor position. Back and forward each move one step. Back is disabled at the anchor. In a lesson's result, forward at the end of the line plays the engine's move and starts exploring.
22. The trail always shows the moves on the board in order, the current one marked, and scrolls to keep it in view.
23. Going back to a position already analysed shows its lines at once, without a new search.

### Words and the board

24. No score appears anywhere without words beside it, except in the rows of engine lines and beside the two moves, where the outcome words are in the same row.
25. Every caption is at most 110 characters and starts with the move it is about.
26. The two moves at the foot of the card each carry an outcome from [15.7](#157-outcomes). For the sample's lesson 1: "Down a knight for a pawn" and "Even game".
27. The result of a lesson shows a pattern from [15.9](#159-patterns-and-habits), its skill, its line for this game, and its habit. For the sample's lesson 1 the pattern is Fork; for its lesson 2, Removed the guard.
28. The advantage bar's width equals his winning chance for the position shown, and its words follow [15.1](#151-how-the-position-stands).
29. "Played in {n} seconds" appears exactly when the move took under `RUSHED_MS` with at least a minute left.
30. The recap lists each lesson with its pattern and result, and shows one habit chosen as in [section 8](#8-recap).

### Layout

Checked in the smoke run at 951 × 669, 669 × 951, 466 × 678, 390 × 760, 360 × 640 and 1440 × 900, in each state of a lesson, exploring, the full game and the recap.

31. Nothing is clipped by the screen and the page does not scroll.
32. At 951 × 669 no element crosses the middle of the screen, and the board is at least 448 px wide.
33. At 390 × 760 the board is at least 384 px wide. At 466 × 678 it is at least 320.
34. The board, the dock and the controls are at the same place in every state of one screen size.
35. Every button is at least 44 px in its smaller dimension, but for the chips and rows named in [11.6](#116-rules-that-hold-everywhere).
36. The text of the card is never cut off by the card's edge in any state at 951 × 669, 466 × 678, 390 × 760, 360 × 640 and 1440 × 900.
37. At 844 × 390 every state can be used: the board is at least 296 px, the controls are on screen, and the card scrolls if it must.

### Speed

38. A verdict on a tried move appears within 1 second on a desktop and within `VERDICT_MS` plus 400 ms on the slowest supported phone, counted from the piece landing.
39. While a search runs, pressing forward ten times in two seconds moves the board ten times, each within 100 ms of its press.
40. A search never updates the screen more often than once in `UPDATE_MS`.
41. No search runs while a question is open and no try is being checked, apart from the one search when the lesson opens. No search runs on the recap or while the page is hidden.
42. Stepping through the two stored lines of a lesson starts no search, and neither does `Play` in the full game while it runs.
43. No more than one engine worker exists while reviewing.

### What is saved

44. A new review has `version` 3, and each moment has a `kind`, a `pattern`, and its three new strings.
45. Finishing a lesson writes its entry to the game. Reloading the page and opening the game shows that lesson on its result.
46. Reaching the recap with all lessons finished sets `reviewed`.
47. A saved review of version 2 is analysed again on opening, and the game's moves, rating and streak are untouched.

### Access

48. The caption is announced when it changes. The board's label says which side is at the bottom, as today.
49. Every control can be reached and pressed with the keyboard, and the keys of [section 12](#12-touch-mouse-and-keys) work.
50. Marks on the board differ by sign as well as colour.

### Checks

51. `npm run build`, `npm test` and `npm run smoke` pass. The unit tests cover the model of lines in [6.2](#62-the-line-on-the-board), the verdicts in [13.3](#133-judging-a-move), the kinds and patterns of [5.1](#51-three-kinds-of-lesson) and [15.9](#159-patterns-and-habits) on the sample game, the three fixes of [15.8](#158-three-fixes-to-the-explanations), and the captions for a failed try. The smoke run plays a game, answers a question by moving a piece, explores one move, and checks the layout criteria above.

## 19. Where the code changes

A map, not a plan. Names are suggestions.

| File | Change |
| --- | --- |
| `src/components/Review.tsx` | Rewritten: the places, the state of each lesson, the line on the board, and the five parts of the screen |
| `src/components/MistakeCard.tsx` | Replaced by the coach card: question, reply, result, exploring |
| `src/components/Replay.tsx` | `Timeline` becomes the trail; `Controls` becomes the one row of buttons |
| `src/components/Board.tsx` | Several marks, rings, thin and ghost arrows, the material pill, the waiting ring. Nothing else changes; it is already interactive through `destinations` |
| `src/components/EvalGraph.tsx`, `MoveList.tsx` | Reused. The move list marks every move of his from the stored scores and badges the lesson moves |
| `src/review/explain.ts` | The three fixes of [15.8](#158-three-fixes-to-the-explanations); `kind`, `pattern` and the three new strings |
| `src/review/walkthrough.ts` | The captions of [15.6](#156-captions) |
| New, in `src/review/` | The model of lines (pure, tested). Judging a move. Threats for the board. The table of patterns. The controller for live searches |
| `src/engine/engine.ts` | An optional callback for lines as they arrive |
| `src/lib/types.ts`, `storage.ts` | The new fields; version 3 |
| `src/lib/sound.ts` | Two sounds |
| `src/styles.css` | The layout of [section 11](#11-layouts), starting from sections 2 to 14 of the mockup stylesheet |
| `scripts/*.test.ts`, `scripts/smoke.mjs` | As criterion 51 says. The smoke run's selectors change with the markup |
| `README.md` | The paragraph on the review |

## 20. Not in Phase 1

Each of these is in a later phase of [tutor-vision.md](tutor-vision.md).

- Practice positions that come back, and the warm-up before a game.
- A page of his patterns, and a focus shown before the game.
- Opponents picked for what he needs, and playing a position out against one.
- More than three lessons per game, and praise for his best move.
- Playing a whole combination out move by move inside a question. In Phase 1 he finds the first move and the coach shows the rest; exploring lets him play it out.
- Saving what he explored.
- A switch to turn the questions off. `Show me` is one press.
- Free-form questions to the coach.

## 21. The mockups

Fourteen static pages in [review-mockups/](review-mockups/), all drawn from one real game, [sample-game.json](review-mockups/sample-game.json). Two of the app's own opponents played it and the app's analysis reviewed it; the mockups put Tido in White's seat against Bruno (1250). White lost in 43 moves after 7. Nxe5. The boards use the app's pieces, and every line and score shown was read off the bundled Stockfish.

| Page | State | Screenshots |
| --- | --- | --- |
| [01](review-mockups/01-lesson-what-it-allowed.html) | Lesson, question 1: find the reply that punishes his move | [Duo open](review-mockups/png/01-lesson-what-it-allowed--duo.png) · [phone](review-mockups/png/01-lesson-what-it-allowed--phone.png) |
| [02](review-mockups/02-lesson-reply-found.html) | Question 1 answered: the fork drawn on the board | [Duo open](review-mockups/png/02-lesson-reply-found--duo.png) · [phone](review-mockups/png/02-lesson-reply-found--phone.png) |
| [03](review-mockups/03-lesson-what-it-cost.html) | End of the punishing line: what it cost | [Duo open](review-mockups/png/03-lesson-what-it-cost--duo.png) · [phone](review-mockups/png/03-lesson-what-it-cost--phone.png) |
| [04](review-mockups/04-lesson-find-better.html) | Question 2: find a better move, with the first hint showing | [Duo open](review-mockups/png/04-lesson-find-better--duo.png) · [phone](review-mockups/png/04-lesson-find-better--phone.png) · [desktop](review-mockups/png/04-lesson-find-better--desktop.png) · [Duo closed](review-mockups/png/04-lesson-find-better--duo-closed.png) |
| [05](review-mockups/05-lesson-wrong-try.html) | Question 2: a try that fails, and the reply that punishes it | [Duo open](review-mockups/png/05-lesson-wrong-try--duo.png) · [phone](review-mockups/png/05-lesson-wrong-try--phone.png) |
| [06](review-mockups/06-lesson-result.html) | Result: the pattern, the habit and both moves | [Duo open](review-mockups/png/06-lesson-result--duo.png) · [phone](review-mockups/png/06-lesson-result--phone.png) · [desktop](review-mockups/png/06-lesson-result--desktop.png) · [Duo closed](review-mockups/png/06-lesson-result--duo-closed.png) |
| [07](review-mockups/07-explore.html) | Exploring: his own move judged, with the engine's lines | [Duo open](review-mockups/png/07-explore--duo.png) · [phone](review-mockups/png/07-explore--phone.png) · [desktop](review-mockups/png/07-explore--desktop.png) |
| [08](review-mockups/08-explore-thinking.html) | Exploring: the moment before the verdict | [Duo open](review-mockups/png/08-explore-thinking--duo.png) · [phone](review-mockups/png/08-explore-thinking--phone.png) |
| [09](review-mockups/09-full-game.html) | Full game: every move, the graph and live lines | [Duo open](review-mockups/png/09-full-game--duo.png) · [phone](review-mockups/png/09-full-game--phone.png) · [desktop](review-mockups/png/09-full-game--desktop.png) |
| [10](review-mockups/10-recap.html) | Recap: the three lessons and the habit to take along | [Duo open](review-mockups/png/10-recap--duo.png) · [phone](review-mockups/png/10-recap--phone.png) |
| [11](review-mockups/11-review-being-prepared.html) | Waiting: the review is still being prepared | [Duo open](review-mockups/png/11-review-being-prepared--duo.png) · [phone](review-mockups/png/11-review-being-prepared--phone.png) |
| [12](review-mockups/12-home-warm-up-and-focus.html) | Later phases: home with a warm-up, a focus and a coach's pick | [Duo open](review-mockups/png/12-home-warm-up-and-focus--duo.png) · [phone](review-mockups/png/12-home-warm-up-and-focus--phone.png) |
| [13](review-mockups/13-warm-up-position.html) | Phase 2: one of his own positions comes back | [Duo open](review-mockups/png/13-warm-up-position--duo.png) · [phone](review-mockups/png/13-warm-up-position--phone.png) |
| [14](review-mockups/14-your-patterns.html) | Phase 3: his patterns over the last ten games | [Duo open](review-mockups/png/14-your-patterns--duo.png) · [phone](review-mockups/png/14-your-patterns--phone.png) |

Screenshots are 951 × 669 for the Duo open, 390 × 844 for a phone with its status and home bars, 1440 × 900 for a desktop and 466 × 678 for the Duo closed.

The pages are responsive, so each can be opened in a browser and resized to any screen in [11.1](#111-sizes). `screens.mjs` holds the content of each page and `mock.css` the styles. After a change, `node docs/review-mockups/build.mjs` writes the pages and `node docs/review-mockups/render.mjs` draws the screenshots with headless Chrome. The screenshots in the repository were then reduced to 256 colours, which makes them a third of the size; a fresh render is in full colour.
