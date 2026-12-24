import chalk from "@beep/chalk";
import { TestTerminal } from "@beep/cli-kit/testing";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  AccountRef,
  AccountsBoardLayout,
  AccountsError,
  AccountsStatusReport,
  AccountsStatusReportJson,
  AccountsUsage,
  AccountUsage,
  AccountUsageOutcome,
  groupAccounts,
  rankAccounts,
  renderAccountsBoard,
  UsageWindow,
  watchAccounts,
} from "@beep/repo-cli/test/Accounts";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertInclude, assertNone, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as TestClock from "effect/testing/TestClock";
import type { KeyInput } from "@beep/cli-kit/testing";
import type { AccountsUsageShape } from "@beep/repo-cli/test/Accounts";

const now = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");

const weekly = (usedPercent: number) =>
  UsageWindow.make({
    kind: "weekly",
    scope: O.none(),
    usedPercent,
    resetsAt: O.some(DateTime.makeUnsafe(DateTime.toEpochMillis(now) + 5 * 3_600_000)),
  });

const signedIn = (
  provider: string,
  label: string,
  windows: ReadonlyArray<UsageWindow>,
  asOf: O.Option<DateTime.Utc> = O.none()
) =>
  AccountUsage.make({
    account: AccountRef.make({ provider, label, source: `/auth/${provider}-${label}.json` }),
    outcome: AccountUsageOutcome.cases.Ok.make({
      identity: O.some(label),
      plan: O.none(),
      windows,
      credits: [],
      limitResets: O.none(),
      asOf,
    }),
  });

const plainBoard = (usages: ReadonlyArray<AccountUsage>) =>
  renderAccountsBoard(
    AccountsStatusReport.make({
      schemaVersion: "accounts-status/v3",
      generatedAt: now,
      groups: groupAccounts(rankAccounts(usages, now), []),
    }),
    AccountsBoardLayout.make({ width: 100, color: false, status: "updated now" })
  );

const tallBoard = A.makeBy(20, (index) => signedIn("claude", `user${index}@example.com`, [weekly(index * 5)]));

const SCREEN_ROWS = 8;

const footerPattern = /lines (\d+)-(\d+) of (\d+)/gu;

const lastFooter = (output: string): O.Option<readonly [number, number, number]> =>
  O.map(A.last(A.fromIterable(Str.matchAll(footerPattern)(output))), (match) => [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ]);

interface Screen {
  readonly columns?: number;
  readonly rows?: number;
  readonly saved?: AccountsStatusReport;
  readonly usage?: Partial<AccountsUsageShape>;
}

const openScreen = Effect.fnUntraced(function* (
  usages: ReadonlyArray<AccountUsage>,
  { columns = 100, rows = SCREEN_ROWS, saved, usage = {} }: Screen = {}
) {
  const terminal = yield* TestTerminal.make({ columns, rows });
  const services = yield* Layer.build(Layer.mergeAll(terminal.layer, MemoryFileSystem.layer, Path.layer));
  if (saved !== undefined) {
    const fs = Context.get(services, FileSystem.FileSystem);
    const text = yield* AccountsStatusReportJson.encode(saved);
    yield* fs.makeDirectory("/fixture/palantiri", { recursive: true });
    yield* fs.writeFileString("/fixture/palantiri/account-headroom.json", text);
  }
  const size = yield* Ref.make({ columns, rows });
  const sizes = yield* Queue.sliding<Terminal.Size>(1);
  const base = Context.get(services, Terminal.Terminal);
  const resizable = Terminal.make({
    ...base,
    columns: Effect.map(Ref.get(size), (now) => now.columns),
    rows: Effect.map(Ref.get(size), (now) => now.rows),
    size: Effect.succeed(sizes),
  });
  const poller = AccountsUsage.of({
    accounts: Effect.succeed([]),
    poll: Effect.fn("AccountsUsage.poll")(function* (ref: AccountRef) {
      return AccountUsage.make({ account: ref, outcome: AccountUsageOutcome.cases.Failed.make({ detail: "offline" }) });
    }),
    snapshots: Effect.succeed(usages),
    signedIn: Effect.succeed([]),
    ...usage,
  });
  const screen = yield* watchAccounts(Duration.seconds(30)).pipe(
    Effect.provideService(Terminal.Terminal, resizable),
    Effect.provideService(AccountsUsage, poller),
    Effect.provideService(FileSystem.FileSystem, Context.get(services, FileSystem.FileSystem)),
    Effect.provideService(Path.Path, Context.get(services, Path.Path)),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { BEEP_PALANTIRI_STATE_ROOT: "/fixture/palantiri" } })
    ),
    Effect.forkChild
  );
  yield* TestClock.adjust("1 second");
  const press = (key: KeyInput.Encoded) =>
    terminal
      .input([key])
      .pipe(Effect.andThen(TestClock.adjust("1 second")), Effect.andThen(terminal.output), Effect.map(lastFooter));
  const paintedBy = Effect.fnUntraced(function* (act: Effect.Effect<unknown>) {
    const before = yield* terminal.output;
    yield* act;
    yield* TestClock.adjust(Duration.zero).pipe(Effect.repeat({ times: 20 }));
    const after = yield* terminal.output;
    return Str.slice(before.length)(after);
  });
  const pressAtOnce = (name: string) => paintedBy(terminal.input([{ name }]));
  const resize = (next: Terminal.Size) => paintedBy(Ref.set(size, next).pipe(Effect.andThen(Queue.offer(sizes, next))));
  return { press, pressAtOnce, resize, screen, terminal };
});

const pollCounter = Effect.map(Ref.make(0), (polls) => ({
  count: Ref.get(polls),
  snapshots: (usages: ReadonlyArray<AccountUsage>, wait: Effect.Effect<unknown> = Effect.void) =>
    Ref.update(polls, (count) => count + 1).pipe(Effect.andThen(wait), Effect.as(usages)),
}));

describe("accounts screen responsiveness", () => {
  const me = signedIn("claude", "me@example.com", [weekly(10)]);

  it.effect("polls the moment r is pressed, without waiting for the next tick of the clock", () =>
    Effect.gen(function* () {
      const polls = yield* pollCounter;
      const { pressAtOnce } = yield* openScreen([], { usage: { snapshots: polls.snapshots([me]) } });
      const before = yield* polls.count;
      const painted = yield* pressAtOnce("r");
      const after = yield* polls.count;
      deepStrictEqual([before, after], [1, 2]);
      assertInclude(painted, "polling");
    })
  );

  it.effect("polls again by itself once the interval is over", () =>
    Effect.gen(function* () {
      const polls = yield* pollCounter;
      yield* openScreen([], { usage: { snapshots: polls.snapshots([me]) } });
      yield* TestClock.adjust("28 seconds");
      const before = yield* polls.count;
      yield* TestClock.adjust("2 seconds");
      const after = yield* polls.count;
      deepStrictEqual([before, after], [1, 2]);
    })
  );

  it.effect("keeps the last reading on screen when a later poll fails, and says so", () =>
    Effect.gen(function* () {
      const answers = yield* Ref.make(true);
      const { pressAtOnce } = yield* openScreen([], {
        columns: 120,
        rows: 40,
        usage: {
          snapshots: Ref.getAndSet(answers, false).pipe(
            Effect.flatMap((isFirst) =>
              isFirst ? Effect.succeed([me]) : Effect.fail(AccountsError.make({ reason: "io", message: "disk gone" }))
            )
          ),
        },
      });
      const painted = yield* pressAtOnce("r");
      assertInclude(painted, "poll failed: disk gone (showing the last reading)");
      assertInclude(painted, "me@example.com");
    })
  );

  it.effect("counts whole minutes up to when Claude may be read again, never zero", () =>
    Effect.gen(function* () {
      yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
      const readBefore = (time: Duration.Input) => [
        signedIn("claude", "me@example.com", [weekly(10)], O.some(DateTime.subtractDuration(now, time))),
      ];
      const early = yield* openScreen(readBefore("2 minutes"), { columns: 120, rows: 40 });
      const inThree = yield* early.terminal.output;
      assertInclude(inThree, "Claude again in 3m");
      yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
      const late = yield* openScreen(readBefore("290 seconds"), { columns: 120, rows: 40 });
      const inOne = yield* late.terminal.output;
      assertInclude(inOne, "Claude again in 1m");
    })
  );

  it.effect("clears each line before writing it, so a full line keeps its last column", () =>
    Effect.gen(function* () {
      const { terminal } = yield* openScreen([me], { rows: 40 });
      const output = yield* terminal.output;
      assertTrue(Str.includes("\u001b[K│")(output));
      assertFalse(/[^\n]\u001b\[[KJ](?:\n|\u001b)/u.test(Str.replaceAll("\u001b[H", "\n")(output)));
    })
  );

  it.effect("polls once more after a running poll when r is pressed during it, however often", () =>
    Effect.gen(function* () {
      const polls = yield* pollCounter;
      const answered = yield* Deferred.make<void>();
      const { pressAtOnce } = yield* openScreen([], {
        usage: { snapshots: polls.snapshots([me], Deferred.await(answered)) },
      });
      yield* pressAtOnce("r");
      yield* pressAtOnce("r");
      const during = yield* polls.count;
      yield* Deferred.succeed(answered, undefined);
      yield* TestClock.adjust("2 seconds");
      const after = yield* polls.count;
      deepStrictEqual([during, after], [1, 2]);
    })
  );

  it.effect("shows each account as it answers and names who it still waits for", () =>
    Effect.gen(function* () {
      const slow = yield* Deferred.make<void>();
      const { pressAtOnce, terminal } = yield* openScreen([], {
        rows: 40,
        usage: {
          accounts: Effect.succeed([
            AccountRef.make({ provider: "kimi", label: "quick@example.com", source: "/auth/quick.json" }),
            AccountRef.make({ provider: "codex", label: "slow@example.com", source: "/auth/slow.json" }),
          ]),
          poll: Effect.fn("AccountsUsage.poll")(function* ({ provider, label }: AccountRef) {
            if (provider === "codex") yield* Deferred.await(slow);
            return signedIn(provider, label, [weekly(10)]);
          }),
        },
      });
      const early = yield* terminal.output;
      assertInclude(early, "quick@example.com");
      assertInclude(early, "polling, waiting for Codex");
      assertFalse(Str.includes("slow@example.com")(early));
      const late = yield* Deferred.succeed(slow, undefined).pipe(
        Effect.andThen(TestClock.adjust("1 second")),
        Effect.andThen(terminal.output)
      );
      assertInclude(late, "slow@example.com");
      const idle = yield* pressAtOnce("up");
      deepStrictEqual(idle, "");
    })
  );

  it.effect("redraws for a new size at once", () =>
    Effect.gen(function* () {
      const { resize } = yield* openScreen([me], { rows: 40 });
      const painted = yield* resize({ columns: 70, rows: 40 });
      assertInclude(painted, `╰${Str.repeat(68)("─")}╯`);
      const small = yield* resize({ columns: 70, rows: 5 });
      deepStrictEqual(O.isSome(lastFooter(small)), true);
    })
  );

  it.effect("paints its own background and gives the terminal's back on exit", () =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const { level } = chalk;
          chalk.level = 3;
          return level;
        }),
        (level) =>
          Effect.sync(() => {
            chalk.level = level;
          })
      );
      const { screen, terminal } = yield* openScreen([me], { rows: 40 });
      yield* terminal.input([{ name: "q" }]);
      yield* Fiber.join(screen);
      const output = yield* terminal.output;
      const paints = Str.split(output, "\u001b[48;2;16;21;19m").length - 1;
      const restores = Str.split(output, "\u001b[49m").length - 1;
      assertTrue(paints > 0);
      deepStrictEqual(restores, paints);
      const last = Str.lastIndexOf("\u001b[48;2;16;21;19m")(output);
      assertTrue(
        O.exists(last, (painted) => O.exists(Str.lastIndexOf("\u001b[49m")(output), (reset) => reset > painted))
      );
    })
  );

  it.effect("says how old a report saved by an earlier run is, not just its time of day", () =>
    Effect.gen(function* () {
      yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
      const { terminal } = yield* openScreen([], {
        rows: 40,
        saved: AccountsStatusReport.make({
          schemaVersion: "accounts-status/v3",
          generatedAt: DateTime.subtract(now, { hours: 60 }),
          groups: groupAccounts(rankAccounts([me], now), []),
        }),
        usage: { snapshots: Effect.never },
      });
      const output = yield* terminal.output;
      assertInclude(output, "me@example.com");
      assertInclude(output, "updated 2d 12h ago");
    })
  );
});

describe("accounts screen scrolling", () => {
  it.effect("pins the title and moves the board by line, page and end for every scroll key", () =>
    Effect.gen(function* () {
      const { press, screen, terminal } = yield* openScreen(tallBoard);
      const total = Str.split(plainBoard(tallBoard), "\n").length - 1;
      const height = SCREEN_ROWS - 2;
      const page = SCREEN_ROWS - 3;
      const maxScroll = total - height;
      assertTrue(maxScroll > page);
      const window = (offset: number) => O.some([offset + 1, offset + height, total] as const);

      const moves: ReadonlyArray<readonly [KeyInput.Encoded, number]> = [
        [{ name: "up" }, 0],
        [{ name: "k" }, 0],
        [{ name: "down" }, 1],
        [{ name: "j" }, 2],
        [{ name: "up" }, 1],
        [{ name: "k" }, 0],
        [{ name: "pagedown" }, page],
        [{ name: "pageup" }, 0],
        [{ name: "space" }, page],
        [{ name: "pageup" }, 0],
        [{ name: "pageup" }, 0],
        [{ name: "end" }, maxScroll],
        [{ name: "down" }, maxScroll],
        [{ name: "pagedown" }, maxScroll],
        [{ name: "home" }, 0],
        [{ name: "g", shift: true }, maxScroll],
        [{ name: "j" }, maxScroll],
        [{ name: "g" }, 0],
        [{ name: "x" }, 0],
      ];
      const seen = yield* Effect.forEach(moves, ([key]) => press(key), { concurrency: 1 });
      deepStrictEqual(
        seen,
        A.map(moves, ([, offset]) => window(offset))
      );

      yield* terminal.input([{ name: "q" }]);
      yield* Fiber.join(screen);
      const output = yield* terminal.output;
      assertTrue(Str.endsWith("\u001b[?25h\u001b[?1049l")(output));
    })
  );

  it.effect("shows a board that fits without a footer, and quits when the input closes", () =>
    Effect.gen(function* () {
      const { press, screen, terminal } = yield* openScreen([signedIn("claude", "me@example.com", [weekly(10)])]);
      const fitted = yield* press({ name: "down" });
      assertNone(fitted);
      yield* terminal.end;
      yield* Fiber.join(screen);
      const output = yield* terminal.output;
      assertInclude(output, "me@example.com");
      assertTrue(Str.endsWith("\u001b[?25h\u001b[?1049l")(output));
    })
  );
});

describe("Antigravity rows", () => {
  it("call a login unreadable, never ready, and say its quota cannot be read", () => {
    const board = plainBoard([
      AccountUsage.make({
        account: AccountRef.make({ provider: "antigravity", label: "g@example.com", source: "/auth/antigravity.json" }),
        outcome: AccountUsageOutcome.cases.Failed.make({
          reason: "unsupported",
          detail: "signed in; T3 Code has not read its quota",
        }),
      }),
    ]);
    assertInclude(board, "Antigravity");
    assertInclude(board, "unreadable");
    assertInclude(board, "signed in; T3 Code has not read its quota");
    assertFalse(Str.includes("no usage reported (idle)")(board));
    assertFalse(/\bready\b/u.test(board));
  });
});
