import { TestTerminal } from "@beep/cli-kit/testing";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  AccountRef,
  AccountsBoardLayout,
  AccountsStatusReport,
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
import { assertFalse, assertInclude, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as TestClock from "effect/testing/TestClock";
import type { KeyInput } from "@beep/cli-kit/testing";

const now = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");

const weekly = (usedPercent: number) =>
  UsageWindow.make({
    kind: "weekly",
    scope: O.none(),
    usedPercent,
    resetsAt: O.some(DateTime.makeUnsafe(DateTime.toEpochMillis(now) + 5 * 3_600_000)),
  });

const signedIn = (provider: string, label: string, windows: ReadonlyArray<UsageWindow>) =>
  AccountUsage.make({
    account: AccountRef.make({ provider, label, source: `/auth/${provider}-${label}.json` }),
    outcome: AccountUsageOutcome.cases.Ok.make({
      identity: O.some(label),
      plan: O.none(),
      windows,
      credits: [],
      limitResets: O.none(),
      asOf: O.none(),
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

const openScreen = Effect.fnUntraced(function* (usages: ReadonlyArray<AccountUsage>) {
  const terminal = yield* TestTerminal.make({ columns: 100, rows: SCREEN_ROWS });
  const services = yield* Layer.build(Layer.mergeAll(terminal.layer, MemoryFileSystem.layer, Path.layer));
  const poller = AccountsUsage.of({
    accounts: Effect.succeed([]),
    poll: Effect.fn("AccountsUsage.poll")(function* (ref: AccountRef) {
      return AccountUsage.make({ account: ref, outcome: AccountUsageOutcome.cases.Failed.make({ detail: "offline" }) });
    }),
    snapshots: Effect.succeed(usages),
    signedIn: Effect.succeed([]),
  });
  const screen = yield* watchAccounts(Duration.seconds(30)).pipe(
    Effect.provideService(Terminal.Terminal, Context.get(services, Terminal.Terminal)),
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
  return { press, screen, terminal };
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
      deepStrictEqual(fitted, O.none());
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
          detail: "signed in; Google serves quota only to its own clients",
        }),
      }),
    ]);
    assertInclude(board, "Antigravity");
    assertInclude(board, "unreadable");
    assertInclude(board, "signed in; Google serves quota only to its own clients");
    assertFalse(Str.includes("no usage reported (idle)")(board));
    assertFalse(/\bready\b/u.test(board));
  });
});
