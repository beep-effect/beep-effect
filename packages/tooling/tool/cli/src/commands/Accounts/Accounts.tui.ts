/**
 * The live accounts screen: a full-screen board that re-polls on a timer.
 *
 * **Details**
 *
 * The screen takes over the terminal's alternate buffer and paints its own
 * dark background, so the text reads the same over a transparent window;
 * leaving it restores what was there. Keys: `r` polls now, `q`, `Esc`, or `Ctrl+C`
 * quits, and a board taller than the terminal scrolls under a pinned title
 * line with `↑`/`↓` or `j`/`k`, `PgUp`/`PgDn` or `Space`, and `g`/`G` or
 * `Home`/`End`. Line wrap is off while the screen is up, so a terminal
 * narrower than the board clips each line instead of breaking the frame. The
 * screen opens on the staged headroom snapshot, when there is one, until the
 * first poll lands. The accounts are polled once per interval. A key or a resize redraws at
 * once, and so does each account's answer: the status line names who a poll still waits for.
 * `r` pressed during a poll starts another one when it ends. A redraw every second keeps the
 * countdown current.
 * When standard output is not a terminal, the board is printed once instead.
 * A poll that fails leaves the last reading on screen and names the failure in
 * the status line until a poll succeeds again.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import { readAccountHeadroomSnapshot, stageAccountHeadroomReport } from "../Palantiri/Palantiri.service.ts";
import {
  AccountsBoardLayout,
  accountsScreenInk,
  renderAccountsBoard,
  renderHours,
  waitingForText,
} from "./Accounts.view.ts";
import { loadAccountsReport, nextClaudePollAt, rerankAccountsReport } from "./AccountsUsage.service.ts";
import type { AccountsProgress, AccountsStatusReport } from "./Accounts.schemas.ts";

const ENTER_SCREEN = "\u001b[?1049h\u001b[?25l\u001b[?7l";
const LEAVE_SCREEN = "\u001b[?7h\u001b[?25h\u001b[?1049l";
const HOME = "\u001b[H";
const CLEAR_LINE = "\u001b[K";
const CLEAR_BELOW = "\u001b[J";
const BEGIN_FRAME = "\u001b[?2026h";
const END_FRAME = "\u001b[?2026l";
const KEYS = "r refresh · q quit";
const PIPED_WIDTH = 100;
const MIN_INTERVAL = Duration.seconds(15);
const PIPED_STDOUT_COLUMNS = 0;

interface WatchState {
  readonly lastError: O.Option<string>;
  readonly nextPollAt: DateTime.Utc;
  readonly polling: boolean;
  readonly progress: O.Option<AccountsStatusReport>;
  readonly report: O.Option<AccountsStatusReport>;
  readonly scroll: number;
  readonly waiting: ReadonlyArray<string>;
}

const clock = (at: DateTime.Utc): string =>
  DateTime.formatLocal(at, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const updatedText = (at: DateTime.Utc, now: DateTime.Utc): string => {
  const age = DateTime.distance(at, now);
  return Duration.isLessThan(age, Duration.hours(12))
    ? `updated ${clock(at)}`
    : `updated ${age.pipe(Duration.toHours, renderHours)} ago`;
};

const secondsUntil = (now: DateTime.Utc, at: DateTime.Utc): number =>
  Math.max(Math.ceil((DateTime.toEpochMillis(at) - DateTime.toEpochMillis(now)) / 1000), 0);

const refreshText = (waiting: ReadonlyArray<string>): string =>
  A.isReadonlyArrayEmpty(waiting) ? "polling…" : `polling, ${waitingForText(waiting)}`;

const claudeText = (state: WatchState, now: DateTime.Utc): ReadonlyArray<string> =>
  O.toArray(
    O.map(
      O.flatMap(state.report, (report) => nextClaudePollAt(report, now)),
      (at) => `Claude again in ${renderHours(Math.ceil(secondsUntil(now, at) / 60) / 60)}`
    )
  );

const statusLine = (state: WatchState, now: DateTime.Utc): string =>
  A.join(
    [
      ...O.toArray(
        O.map(
          state.lastError,
          (message) => `poll failed: ${message}${O.isSome(state.report) ? " (showing the last reading)" : ""}`
        )
      ),
      ...(state.polling ? [refreshText(state.waiting)] : []),
      ...O.toArray(O.map(state.report, (report) => updatedText(report.generatedAt, now))),
      ...(state.polling ? [] : [`next poll in ${secondsUntil(now, state.nextPollAt)}s`, ...claudeText(state, now)]),
    ],
    " · "
  );

/**
 * The lines a screen paints and the largest scroll offset that still moves
 * the board.
 *
 * @category models
 * @since 0.0.0
 */
export type AccountsViewport = readonly [lines: ReadonlyArray<string>, maxScroll: number];

/**
 * Cut a board down to a terminal's height: the title line stays pinned and
 * the rest scrolls.
 *
 * **Details**
 *
 * When the board fits, every line shows and the scroll range is zero. When it
 * does not, the last line names the lines shown and the scroll keys, and the
 * returned offset is clamped to what can actually scroll.
 *
 * **Example** (Scroll a tall board)
 *
 * ```ts
 * import { accountsViewport } from "@beep/repo-cli/test/Accounts"
 *
 * const [lines, maxScroll] = accountsViewport("title\na\nb\nc\nd\ne", 4, 99)
 * console.log(maxScroll) // 3
 * console.log(lines.slice(0, 3)) // ["title", "d", "e"]
 * ```
 *
 * @param board - The rendered board, title line first.
 * @param rows - The terminal's height in rows.
 * @param scroll - The requested scroll offset, in board lines below the title.
 * @returns The lines to paint and the largest useful scroll offset.
 * @category formatting
 * @since 0.0.0
 */
export const accountsViewport: {
  (rows: number, scroll: number): (board: string) => AccountsViewport;
  (board: string, rows: number, scroll: number): AccountsViewport;
} = dual(3, (board: string, rows: number, scroll: number): AccountsViewport => {
  const [title = "", ...body] = Str.split(board, "\n");
  const room = Math.max(rows - 1, 1);
  if (body.length <= room) return [[title, ...body], 0];
  const height = Math.max(room - 1, 1);
  const maxScroll = body.length - height;
  const offset = Math.min(Math.max(scroll, 0), maxScroll);
  const footer = ` lines ${offset + 1}-${offset + height} of ${body.length}  ·  ↑↓ j k scroll  ·  PgUp PgDn  ·  g G ends`;
  return [[title, ...A.take(A.drop(body, offset), height), footer], maxScroll];
});

const frameOf = (lines: ReadonlyArray<string>): string => {
  const { paint, unpaint } = accountsScreenInk();
  const painted = A.join(
    A.map(lines, (line, index) => `${index === lines.length - 1 ? CLEAR_BELOW : CLEAR_LINE}${line}`),
    "\n"
  );
  return `${BEGIN_FRAME}${HOME}${paint}${painted}${unpaint}${END_FRAME}`;
};

const isQuit = (input: Terminal.UserInput): boolean =>
  input.key.name === "q" || input.key.name === "escape" || (input.key.ctrl && input.key.name === "c");

const isRefresh = (input: Terminal.UserInput): boolean => input.key.name === "r";

type ScrollMove = (scroll: number, max: number, page: number) => number;

const lineDown: ScrollMove = (scroll) => scroll + 1;
const lineUp: ScrollMove = (scroll) => scroll - 1;
const pageDown: ScrollMove = (scroll, _, page) => scroll + page;
const pageUp: ScrollMove = (scroll, _, page) => scroll - page;
const toEnd: ScrollMove = (_, max) => max;
const toStart: ScrollMove = () => 0;

const scrollMoves = HashMap.make(
  ["down", lineDown],
  ["j", lineDown],
  ["up", lineUp],
  ["k", lineUp],
  ["pagedown", pageDown],
  ["space", pageDown],
  ["pageup", pageUp],
  ["end", toEnd],
  ["shift+g", toEnd],
  ["home", toStart],
  ["g", toStart]
);

const scrollKey = ({ key }: Terminal.UserInput): string => (key.name === "g" && key.shift ? "shift+g" : key.name);

const scrollStep = (input: Terminal.UserInput, page: number): O.Option<(scroll: number, max: number) => number> =>
  O.map(HashMap.get(scrollMoves, scrollKey(input)), (move) => (scroll: number, max: number) => move(scroll, max, page));

const printOnce = Effect.gen(function* () {
  const report = yield* readAccountHeadroomSnapshot.pipe(
    Effect.flatMap(loadAccountsReport),
    Effect.tap(stageAccountHeadroomReport)
  );
  yield* Console.log(
    renderAccountsBoard(
      report,
      AccountsBoardLayout.make({ width: PIPED_WIDTH, color: false, status: `updated ${clock(report.generatedAt)}` })
    )
  );
});

/**
 * Run the live accounts screen until the operator quits.
 *
 * **Example** (Build the screen effect)
 *
 * ```ts
 * import { watchAccounts } from "@beep/repo-cli/test/Accounts"
 * import * as Duration from "effect/Duration"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(watchAccounts(Duration.minutes(1)))) // true
 * ```
 *
 * @param interval - Time between polls; at least 15 seconds.
 * @returns An effect that ends when the operator quits.
 * @category commands
 * @since 0.0.0
 */
export const watchAccounts = Effect.fn("Accounts.watch")(function* (interval: Duration.Duration) {
  const terminal = yield* Terminal.Terminal;
  if ((yield* terminal.columns) === PIPED_STDOUT_COLUMNS) return yield* printOnce;

  const every = Duration.max(interval, MIN_INTERVAL);
  const seed = yield* readAccountHeadroomSnapshot;
  const state = yield* Ref.make<WatchState>({
    report: seed,
    progress: O.none(),
    waiting: [],
    lastError: O.none(),
    polling: false,
    nextPollAt: yield* DateTime.now,
    scroll: 0,
  });
  const scrollRange = yield* Ref.make(0);
  const lastFrame = yield* Ref.make("");
  const drawing = yield* Semaphore.make(1);
  const requests = yield* Queue.sliding<void>(1);
  const { text } = accountsScreenInk();

  const draw = Effect.gen(function* () {
    const current = yield* Ref.get(state);
    const now = yield* DateTime.now;
    const width = yield* terminal.columns;
    const rows = yield* terminal.rows;
    const layout = AccountsBoardLayout.make({ width, color: true, status: statusLine(current, now), keys: KEYS });
    const body = O.match(
      O.orElse(current.progress, () => current.report),
      {
        onNone: () =>
          `${text(` Accounts  ${layout.status} · ${KEYS}`)}\n\n${text(current.polling ? " polling every account…" : " no reading yet")}`,
        onSome: (report) => renderAccountsBoard(rerankAccountsReport(report, now), layout),
      }
    );
    const [lines, maxScroll] = accountsViewport(body, rows, current.scroll);
    yield* Ref.set(scrollRange, maxScroll);
    const frame = frameOf(maxScroll === 0 ? lines : [...A.dropRight(lines, 1), ...A.map(A.takeRight(lines, 1), text)]);
    if (frame === (yield* Ref.get(lastFrame))) return;
    yield* Ref.set(lastFrame, frame);
    yield* terminal.display(frame).pipe(Effect.ignore);
  }).pipe(drawing.withPermit);

  const showProgress = Effect.fn("Accounts.showProgress")(function* ({ report, waiting }: AccountsProgress) {
    yield* Ref.update(state, (current) => ({ ...current, progress: O.some(report), waiting }));
    yield* draw;
  });

  const poll = Effect.gen(function* () {
    yield* Ref.update(state, (current) => ({ ...current, polling: true, waiting: [] }));
    yield* draw;
    const previous = (yield* Ref.get(state)).report;
    const [report, lastError] = yield* loadAccountsReport(previous, showProgress).pipe(
      Effect.tap(stageAccountHeadroomReport),
      Effect.match({
        onFailure: (error) => [previous, O.some(error.message)] as const,
        onSuccess: (next) => [O.some(next), O.none<string>()] as const,
      })
    );
    const now = yield* DateTime.now;
    yield* Ref.update(state, (current) => ({
      ...current,
      report,
      lastError,
      progress: O.none(),
      polling: false,
      nextPollAt: DateTime.addDuration(now, every),
    }));
    yield* draw;
    yield* Queue.take(requests).pipe(Effect.timeoutOrElse({ duration: every, orElse: () => Effect.void }));
  });

  const scrollBy = Effect.fn("Accounts.scrollBy")(function* (step: (scroll: number, max: number) => number) {
    const max = yield* Ref.get(scrollRange);
    yield* Ref.update(state, (current) => ({
      ...current,
      scroll: Math.min(Math.max(step(Math.min(current.scroll, max), max), 0), max),
    }));
    yield* draw;
  });

  const repaint = Ref.set(lastFrame, "").pipe(Effect.andThen(draw));

  yield* Effect.acquireRelease(terminal.display(ENTER_SCREEN).pipe(Effect.ignore), () =>
    terminal.display(LEAVE_SCREEN).pipe(Effect.ignore)
  );
  yield* poll.pipe(Effect.forever, Effect.forkScoped);
  yield* draw.pipe(Effect.andThen(Effect.sleep("1 second")), Effect.forever, Effect.forkScoped);
  const sizes = yield* terminal.size;
  yield* Queue.take(sizes).pipe(Effect.andThen(repaint), Effect.forever, Effect.ignore, Effect.forkScoped);

  const input = yield* terminal.readInput;
  const keys: Effect.Effect<void> = Queue.take(input).pipe(
    Effect.matchEffect({
      onFailure: () => Effect.void,
      onSuccess: (key) =>
        isQuit(key)
          ? Effect.void
          : isRefresh(key)
            ? Queue.offer(requests, undefined).pipe(Effect.andThen(Effect.suspend(() => keys)))
            : Effect.flatMap(terminal.rows, (rows) =>
                O.match(scrollStep(key, Math.max(rows - 3, 1)), {
                  onNone: () => Effect.void,
                  onSome: scrollBy,
                })
              ).pipe(Effect.andThen(Effect.suspend(() => keys))),
    })
  );
  yield* keys;
}, Effect.scoped);
