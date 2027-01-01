import { type ReactNode, useMemo } from 'react';
import { moveLabel, playLine, turnOf } from '../lib/chess.ts';
import { signed } from '../lib/rating.ts';
import type { Streak } from '../lib/streak.ts';
import type { GameRecord } from '../lib/types.ts';
import { DEEP_CANDIDATES, scanShare } from '../review/analyze.ts';
import { LIVE_MULTIPV } from '../review/config.ts';
import * as L from '../review/lesson.ts';
import * as N from '../review/lines.ts';
import type { Live } from '../review/live.ts';
import { PATTERNS } from '../review/patterns.ts';
import { ANSWER_WORDS, factsFor, isRushed, pickFocus, recapSummary, timesSeen } from '../review/recap.ts';
import { endOf, formatScore, TAG_MARK } from '../review/score.ts';
import type { Session } from '../review/session.ts';
import type { Grade } from '../review/verdict.ts';
import { moveNumber, numbered } from '../review/walkthrough.ts';
import { Icon, type IconName } from './Icon.tsx';
import { MoveList, tagClass } from './MoveList.tsx';
import { Rich } from './Replay.tsx';
import { StreakBadge } from './StreakBadge.tsx';

type Mood = 'ask' | 'found' | 'shown' | 'miss' | 'explore' | 'wait';

function Eyebrow({ mood, icon, children, aside }: { mood: Mood; icon?: IconName; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={`eyebrow state-${mood}`}>
      <span className="state" data-testid="state">
        {icon && <Icon name={icon} />}
        {children}
      </span>
      {aside}
    </div>
  );
}

function Say({ above, title, below }: { above?: string; title: string; below?: string }) {
  return (
    <div className="say">
      {above && (
        <p className="context">
          <Rich text={above} />
        </p>
      )}
      <h2>{title}</h2>
      {below && (
        <p className="ask">
          <Rich text={below} />
        </p>
      )}
    </div>
  );
}

const Body = ({ children, extra }: { children: ReactNode; extra?: boolean }) =>
  children ? <p className={`body${extra ? ' extra' : ''}`}>{children}</p> : null;

function EngineStopped({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="stopped">
      <p className="body">The engine stopped.</p>
      <button type="button" className="secondary" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/* ---------- The two moves ---------- */

function Compare({ session, lesson, state }: { session: Session; lesson: L.Lesson; state: L.LessonState }) {
  const { phase, nav, played, best } = state;
  const { moment, record } = lesson;
  const exploring = N.exploring(nav);
  const known = phase === 'result';
  const canPlay = phase === 'punish' || known || L.canReview(state);
  const canBetter = phase === 'punish' || known;
  const on = (kind: N.LineKind) => nav.line.kind === kind && phase !== 'better';
  return (
    <div className={`compare${known ? '' : ' filling'}${exploring ? ' aside-lines' : ''}`} role="group" aria-label="The two moves">
      <button
        type="button"
        className={`played${phase === 'reply' ? ' asking' : ''}`}
        data-testid="compare-played"
        aria-pressed={canPlay ? on('played') : undefined}
        disabled={!canPlay}
        onClick={() => session.choose('played')}
      >
        <span className="glyphmark">{TAG_MARK[moment.tag]}</span>
        <span className="what">
          <span>
            You played <b>{record.san}</b>
          </span>
          <span className="outcome">{phase === 'reply' ? 'What does it allow?' : played.outcome}</span>
        </span>
        <span className="score">{formatScore(played.score)}</span>
      </button>
      <button
        type="button"
        className={`better${known ? '' : phase === 'better' ? ' asking' : ' locked'}`}
        data-testid="compare-better"
        aria-pressed={known ? on('better') : undefined}
        disabled={!canBetter}
        onClick={() => session.choose('better')}
      >
        <span className="glyphmark">{known ? <Icon name="check" /> : '?'}</span>
        <span className="what">
          {known ? (
            <span>
              Better <b>{best.line.moves[0].san}</b>
            </span>
          ) : (
            <span>Better move</span>
          )}
          <span className="outcome">{known ? best.outcome : phase === 'better' ? 'Yours to find' : 'Comes next'}</span>
        </span>
        {known && <span className="score">{formatScore(best.score)}</span>}
      </button>
    </div>
  );
}

/* ---------- A lesson ---------- */

function LessonHead({ session, lesson, state }: { session: Session; lesson: L.Lesson; state: L.LessonState }) {
  const { moment, record, index } = lesson;
  const count = lesson.asksReply ? 3 : 2;
  const now = state.phase === 'result' ? count - 1 : state.phase === 'better' ? count - 2 : 0;
  const spent = Math.max(1, Math.round(record.spent / 1000));
  const rushed = isRushed(record);
  return (
    <>
      <div className="beats" role="img" aria-label={`Step ${now + 1} of ${count}`}>
        {Array.from({ length: count }, (_, i) => (
          <i key={i} className={i < now ? 'done' : i === now ? 'now' : undefined} />
        ))}
      </div>
      <p className="meta">
        <span className="mistake-count">
          Mistake {index + 1} of {session.lessons.length} · Move {moveNumber(moment.ply)}
        </span>
        <span className={`fact severity ${tagClass(moment.tag)}`}>{moment.tag}</span>
        {record.spent > 0 && (
          <span className={`fact${rushed ? ' rushed' : ''}`} title="Time spent on this move">
            <Icon name="clock" />
            {spent < 90 ? `${spent}s` : `${Math.round(spent / 60)}m`}
          </span>
        )}
      </p>
    </>
  );
}

function Question({ session, lesson, state }: { session: Session; lesson: L.Lesson; state: L.LessonState }) {
  const first = state.phase === 'reply';
  const words = L.tryWords(lesson, state);
  if (words) {
    return (
      <>
        <Eyebrow mood="miss">{words.label}</Eyebrow>
        <div className="talk" key={`try-${state.attempt!.step.uci}`} data-swipe>
          <Say title={words.headline} />
          <Body>{words.body}</Body>
          <Body extra>{words.more}</Body>
        </div>
      </>
    );
  }
  const q = first ? L.replyQuestion(lesson) : L.betterQuestion(lesson, session.several(lesson));
  const hint = L.hintFor(lesson, first ? 'reply' : 'better', state[first ? 'reply' : 'better'].hints);
  return (
    <>
      <Eyebrow mood="ask">{first ? `Your turn · play ${lesson.opponent}’s move` : 'Your turn'}</Eyebrow>
      <div className="talk" key={state.phase}>
        <Say above={q.above} title={q.ask} below={state.repeated ? 'That is the move you played. Look for another.' : q.below} />
        {hint && (
          <p className="hint" key={hint.text} data-testid="hint">
            <Icon name="bulb" />
            <span>{hint.text}</span>
          </p>
        )}
        {session.live.failed && <EngineStopped onRetry={() => session.retryEngine()} />}
      </div>
    </>
  );
}

function Punishment({ lesson, state }: { lesson: L.Lesson; state: L.LessonState }) {
  const { played, nav } = state;
  const shown = state.reply.answer === 'shown' || state.reply.answer === null;
  if (N.atEnd(nav)) {
    return (
      <>
        <Eyebrow mood="miss">What it cost</Eyebrow>
        <div className="talk" key="cost" data-swipe>
          <Say title={L.costHeadline(played.outcome)} />
          <Body>{L.costSentence(lesson, played)}</Body>
          <Body extra>{L.invite(played)}</Body>
        </div>
      </>
    );
  }
  return (
    <>
      <Eyebrow mood={shown ? 'shown' : 'found'} icon={shown ? undefined : 'check'}>
        {shown ? 'Here it is' : 'Found it'}
      </Eyebrow>
      <div className="talk" key="reply" data-swipe>
        <Say title={L.replyHeadline(played.diagnosis)} />
        <Body>{L.replyBody(lesson, played)}</Body>
        <Body extra>Step through to see what it cost.</Body>
      </div>
    </>
  );
}

const FACT_ICON = { rushed: 'clock', trouble: 'clock', seen: 'repeat', also: null } as const;

function Result({ session, lesson, state, games }: { session: Session; lesson: L.Lesson; state: L.LessonState; games: GameRecord[] }) {
  const { moment, record } = lesson;
  const pattern = PATTERNS[moment.pattern];
  const seen = useMemo(() => timesSeen(games, session.record, moment.pattern), [games, session, moment.pattern]);
  const facts = factsFor(record, moment.pattern, seen, session.alsoGood(lesson, [state.best.line.moves[0].uci]));
  const shown = state.found === 'shown';
  return (
    <>
      <Eyebrow
        mood={shown ? 'shown' : 'found'}
        icon={shown ? undefined : 'check'}
        aside={
          <span className="aside">
            {state.revisited && !lesson.forced && (
              <button type="button" className="link" onClick={session.restart}>
                Try again
              </button>
            )}
            <b className="pattern-name">{pattern.name}</b>
          </span>
        }
      >
        {shown ? 'Here is the move' : state.found === 'good' ? 'Good move' : 'You found it'}
      </Eyebrow>
      <div className="talk result" key="result" data-swipe>
        <div className="takeaway" data-testid="pattern">
          <span className="pattern-icon">
            <Icon name={pattern.icon} />
          </span>
          <p className="name">
            <b>{pattern.name}</b>
            <span>{pattern.skill}</span>
          </p>
          <p className="what">{moment.happened}</p>
        </div>
        <div className="habit">
          <p className="eyebrow state-found">Next time</p>
          <q>{moment.lesson}</q>
        </div>
        {facts.length > 0 && (
          <p className="facts">
            {facts.map(({ kind, text }) => {
              const icon = FACT_ICON[kind];
              return (
                <span key={kind} className={`fact ${kind}`}>
                  {icon && <Icon name={icon} />}
                  {text}
                </span>
              );
            })}
          </p>
        )}
      </div>
    </>
  );
}

/* ---------- Exploring ---------- */

interface LinesProps {
  session: Session;
  nav: N.Nav;
  onPreview: (uci: string | null) => void;
  idle?: boolean;
}

function rowsOf(fen: string, ply: number, live: Live | undefined) {
  return (live?.rows ?? []).slice(0, LIVE_MULTIPV).flatMap(({ score, pv }) => {
    const [first, ...rest] = playLine(fen, pv.slice(0, 5));
    if (!first) return [];
    const text = rest
      .map((step, i) => {
        const at = ply + i + 1;
        return i === 0 || at % 2 === 0 ? `${moveLabel(at)} ${step.san}` : step.san;
      })
      .join(' ');
    return [{ uci: first.uci, san: first.san, score: formatScore(score), rest: text }];
  });
}

function EngineLines({ session, nav, onPreview, idle }: LinesProps) {
  const fen = N.fenOf(nav);
  const live = idle ? undefined : session.live.get(fen);
  const ply = N.plyOfCursor(nav);
  const rows = useMemo(() => rowsOf(fen, ply, live), [fen, ply, live]);
  const mine = turnOf(fen) === session.user;
  if (endOf(fen)) return <p className="lines-end">The game ends here.</p>;
  if (N.isFull(nav)) return <p className="lines-end">That is as far as this line goes.</p>;
  if (session.live.failed) return <EngineStopped onRetry={() => session.retryEngine()} />;
  const thinking = !live?.done;
  const pending = thinking ? Math.max(0, LIVE_MULTIPV - rows.length) : 0;
  return (
    <div className={`lines${mine ? ' mine' : ''}`} data-testid="lines" data-done={!thinking} onPointerLeave={() => onPreview(null)}>
      <p className="lines-head">
        <span>{mine ? 'Your best moves here' : `${session.opponent}’s best replies`}</span>
        <span className={`depth${thinking ? ' thinking' : ''}`}>
          <i />
          {idle ? 'paused' : live?.depth ? `depth ${live.depth}` : 'thinking'}
        </span>
      </p>
      {rows.map((row, i) => (
        <button
          key={i}
          type="button"
          className={row.uci === live?.lines[0]?.pv[0] ? 'first' : undefined}
          data-uci={row.uci}
          onClick={() => {
            onPreview(null);
            session.follow(row.uci);
          }}
          onPointerEnter={(event) => (event.pointerType === 'mouse' || (event.pointerType === 'pen' && !event.buttons)) && onPreview(row.uci)}
        >
          <span className="move">{row.san}</span>
          <span className="score">{row.score}</span>
          <span className="rest">{row.rest}</span>
        </button>
      ))}
      {Array.from({ length: pending }, (_, i) => (
        <div key={`p${i}`} className="pending" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

const VERDICT_CLASS: Record<Grade, string> = { best: 'best', good: 'good', inaccuracy: 'slight', mistake: 'weak', blunder: 'bad' };

function Exploring({ session, nav, onPreview }: { session: Session; nav: N.Nav; onPreview: (uci: string | null) => void }) {
  const step = N.moveOf(nav);
  const ply = N.plyOfCursor(nav);
  const verdict = step?.by === 'user' ? session.verdict(nav.line, nav.at) : null;
  const lead = step ? numbered(ply - 1, step.san) : `Move ${moveNumber(ply)}`;
  let words = '';
  let detail = '';
  let look = 'plain';
  if (!step) {
    words = 'where you started';
  } else if (step.by === 'user') {
    if (verdict) {
      ({ words, detail } = verdict);
      look = VERDICT_CLASS[verdict.grade];
    } else if (!session.live.failed) {
      words = 'checking…';
      detail = 'The coach is looking at what follows.';
    }
  } else if (step.by === 'engine') {
    words = step.move.color === session.user ? 'engine’s choice' : `${session.opponent}’s best`;
    look = step.move.color === session.user ? 'best' : 'plain';
  } else {
    words = 'from the lesson';
  }
  return (
    <>
      <Eyebrow
        mood="explore"
        icon="compass"
        aside={
          <button type="button" className="aside link" onClick={session.comeBack}>
            <Icon name="back" />
            {session.lesson ? 'Back to the lesson' : 'Back to the game'}
          </button>
        }
      >
        Exploring
      </Eyebrow>
      <div className={`verdict ${look}`} data-testid="verdict" data-grade={verdict?.grade} data-swipe>
        <h2>
          {lead} <em>{words}</em>
        </h2>
        <Body>{detail}</Body>
      </div>
      <EngineLines session={session} nav={nav} onPreview={onPreview} />
    </>
  );
}

/* ---------- Full game, recap, waiting ---------- */

function FullGame({ session, onPreview }: { session: Session; onPreview: (uci: string | null) => void }) {
  const { game, autoplay } = session.state;
  const lessons = useMemo(() => new Map(session.lessons.map((l) => [l.moment.ply, l.index])), [session]);
  const open = useMemo(() => (index: number) => session.go({ kind: 'lesson', index }), [session]);
  const total = Math.ceil(game.line.moves.length / 2);
  const here = game.at ? session.lessons.find((l) => l.moment.ply === game.at - 1) : undefined;
  return (
    <>
      <p className="meta keep">
        <span>
          {game.at ? `Move ${moveNumber(game.at - 1)} of ${total}` : `${total} moves`} · you were {session.user === 'w' ? 'White' : 'Black'}
        </span>
        {here && (
          <button type="button" className="link open-lesson" onClick={() => open(here.index)}>
            Open lesson {here.index + 1}
          </button>
        )}
        <span className="fact">
          Accuracy <b>{session.review!.accuracy}%</b>
        </span>
      </p>
      <MoveList moves={session.record.moves} current={game.at} onSelect={session.seek} tags={session.tags} lessons={lessons} onLesson={open} />
      <div className="divider" />
      <EngineLines session={session} nav={game} onPreview={onPreview} idle={autoplay} />
    </>
  );
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

function Recap({ session, record, games, streak }: { session: Session; record: GameRecord; games: GameRecord[]; streak: Streak }) {
  const moments = session.review!.moments;
  const results = moments.map((_, i) => record.lessons?.[i] ?? null);
  const focus = pickFocus(moments, (pattern) => timesSeen(games, record, pattern), sameDay(record.date, Date.now()) ? 'today' : 'in this game');
  const done = session.lessons.every((l) => session.isFinished(l.index));
  const delta = record.ratingAfter - record.ratingBefore;
  return (
    <>
      <div className="recap-head">
        <h2>{done ? 'Review done' : 'Your review'}</h2>
        <p>{recapSummary(moments.length, results)}</p>
      </div>
      {moments.length > 0 && (
        <div className="lessons">
          {session.lessons.map((lesson, i) => {
            const answer = results[i]?.better;
            return (
              <button key={i} type="button" onClick={() => session.go({ kind: 'lesson', index: i })}>
                <b className={`num ${tagClass(lesson.moment.tag)}`}>{i + 1}</b>
                <span>
                  <span className="title">{PATTERNS[lesson.moment.pattern].name}</span>
                  <span className="sub">
                    Move {moveNumber(lesson.moment.ply)} · {lesson.record.san} {lesson.diagnosis.gist}
                  </span>
                </span>
                <span className={`outcome-pill ${answer ?? 'shown'}`}>
                  <Icon name={!answer ? 'next' : answer === 'shown' ? 'eye' : 'check'} />
                  {answer ? ANSWER_WORDS[answer] : lesson.forced ? 'Only move' : 'To do'}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {focus && (
        <div className="focus" data-testid="focus">
          <p className="eyebrow state-found">Take this into your next game</p>
          <q>{focus.habit}</q>
          <p>{focus.reason}</p>
        </div>
      )}
      <div className={`stats ${record.outcome}`}>
        <span aria-label={`Rating ${record.ratingBefore} to ${record.ratingAfter}`}>
          Rating {record.ratingBefore} → <b>{record.ratingAfter}</b>
          <em>{signed(delta)}</em>
        </span>
        <StreakBadge streak={streak} compact />
      </div>
    </>
  );
}

function Waiting({ session, progress, failed, onRetry }: { session: Session; progress: number; failed: boolean; onRetry: () => void }) {
  const plies = session.record.moves.length;
  if (session.review) {
    const count = session.lessons.length;
    return (
      <>
        <Eyebrow mood="found" icon="check">
          Review ready
        </Eyebrow>
        <div className="talk">
          <Say
            title={count ? `${count} ${count === 1 ? 'moment' : 'moments'} to work through` : 'Nothing to criticise'}
            below="Start the review when you are ready."
          />
        </div>
      </>
    );
  }
  if (failed) {
    return (
      <>
        <Eyebrow mood="wait">Reviewing your game</Eyebrow>
        <div className="stopped">
          <p className="body">The analysis stopped before it finished.</p>
          <button type="button" className="secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </>
    );
  }
  const now = progress >= 0.99 ? 2 : progress >= scanShare(plies) - 1e-9 ? 1 : 0;
  const looks = Math.min(DEEP_CANDIDATES, Math.ceil(plies / 2));
  const steps = [
    now > 0 ? `Read all ${plies + 1} positions` : `Reading all ${plies + 1} positions`,
    `Looking deeper at your ${looks} costliest moves`,
    'Working out why each one failed',
  ];
  return (
    <>
      <Eyebrow mood="wait">Reviewing your game</Eyebrow>
      <div className="talk">
        <Say title="Finding the three moments that mattered" below="About five seconds. Your first question follows." />
        <div className="progress" role="progressbar" aria-label="Review progress" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
        <ul className="checklist">
          {steps.map((text, i) => (
            <li key={i} className={i < now ? 'done' : i === now ? 'now' : 'later'}>
              {i < now ? <Icon name="check" /> : <i />}
              {text}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/* ---------- The card ---------- */

interface Props {
  session: Session;
  record: GameRecord;
  games: GameRecord[];
  streak: Streak;
  progress: number;
  failed: boolean;
  onRetry: () => void;
  onPreview: (uci: string | null) => void;
}

export function CoachCard({ session, record, games, streak, progress, failed, onRetry, onPreview }: Props) {
  const { place, game } = session.state;
  const open = session.lesson;
  let content: ReactNode;
  let kind: string = place.kind;
  if (open) {
    const { lesson, state } = open;
    const exploring = N.exploring(state.nav);
    kind = exploring ? 'explore' : state.attempt ? (state.attempt.outcome ?? 'checking') : state.phase;
    content = (
      <>
        <LessonHead session={session} lesson={lesson} state={state} />
        {exploring ? (
          <Exploring session={session} nav={state.nav} onPreview={onPreview} />
        ) : state.phase === 'punish' ? (
          <Punishment lesson={lesson} state={state} />
        ) : state.phase === 'result' ? (
          <Result session={session} lesson={lesson} state={state} games={games} />
        ) : (
          <Question session={session} lesson={lesson} state={state} />
        )}
        <Compare session={session} lesson={lesson} state={state} />
      </>
    );
  } else if (place.kind === 'game') {
    if (N.exploring(game)) {
      kind = 'explore';
      content = <Exploring session={session} nav={game} onPreview={onPreview} />;
    } else content = <FullGame session={session} onPreview={onPreview} />;
  } else if (place.kind === 'recap') {
    content = <Recap session={session} record={record} games={games} streak={streak} />;
  } else {
    content = <Waiting session={session} progress={progress} failed={failed} onRetry={onRetry} />;
  }
  return (
    <article className={`coach coach-${kind}${open?.state.repeated ? ' repeated' : ''}`} data-testid="coach" data-state={kind} aria-label="Coach">
      {content}
    </article>
  );
}
