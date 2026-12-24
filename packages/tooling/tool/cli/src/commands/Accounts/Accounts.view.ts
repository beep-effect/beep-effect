/**
 * The accounts board: one panel per provider, each account on one line with
 * its quota bar, and a dimmed line of detail under it.
 *
 * **Details**
 *
 * Every function here is pure: it turns a report into text. The live screen
 * (`accounts` with no subcommand) and the one-shot `accounts status` print the
 * same board.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import defaultChalk, { Chalk } from "@beep/chalk";
import { Fmt } from "@beep/cli-kit/Fmt";
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountAvailability, AccountUsageOutcome, StaleReason, UsageReading } from "./Accounts.schemas.ts";
import type {
  AccountGroup,
  AccountRanking,
  AccountSection,
  AccountsStatusReport,
  CreditBalance,
  UsageWindow,
} from "./Accounts.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/Accounts.view");

/**
 * How to draw the board: its width in columns, whether to color it, and the
 * status text shown next to the title.
 *
 * **Example** (Lay out a plain board)
 *
 * ```ts
 * import { AccountsBoardLayout } from "@beep/repo-cli/test/Accounts"
 *
 * const layout = AccountsBoardLayout.make({ width: 100, color: false, status: "updated 14:02" })
 * console.log(layout.width) // 100
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountsBoardLayout extends S.Opaque<AccountsBoardLayout, { readonly brand: unique symbol }>()(
  S.Struct({ width: S.Int, color: S.Boolean, status: S.String }).pipe(
    $I.annoteSchema("AccountsBoardLayout", { description: "Width, coloring, and title status of the accounts board." })
  )
) {}

/**
 * Render a span of hours as the operator reads it: days and hours, or hours
 * and minutes under a day.
 *
 * **Example** (Render spans)
 *
 * ```ts
 * import { renderHours } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(renderHours(136.5)) // "5d 16h"
 * console.log(renderHours(3.25)) // "3h 15m"
 * console.log(renderHours(0.5)) // "30m"
 * ```
 *
 * @param hours - A non-negative span in hours.
 * @returns The span in its two largest units, or minutes alone under an hour.
 * @category formatting
 * @since 0.0.0
 */
export const renderHours = (hours: number): string => {
  const minutes = Math.max(Math.round(hours * 60), 0);
  const days = Math.floor(minutes / 1440);
  const restHours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${restHours}h`;
  return restHours > 0 ? `${restHours}h ${minutes % 60}m` : `${minutes}m`;
};

const MIN_WIDTH = 64;
const MAX_WIDTH = 120;
const STATUS_WIDTH = 12;
const PERCENT_WIDTH = 9;
const RESET_WIDTH = 7;
const MAX_LABEL_WIDTH = 30;
const MIN_BAR_WIDTH = 4;
const LONG_LEGEND_WIDTH = 80;
const MILLIS_PER_HOUR = 3_600_000;

const sectionTitle: Readonly<Record<AccountSection, string>> = {
  claude: "Claude",
  codex: "Codex",
  supergrok: "SuperGrok Heavy",
  muse: "Muse",
  junie: "JetBrains AI",
  kimi: "Kimi Code",
  antigravity: "Antigravity",
  other: "Other",
};

const productName: Readonly<Record<string, string>> = {
  grok: "Grok Build",
  cursor: "Cursor",
  "grok-bot": "Grok Bot",
};

const isRanked = (section: AccountSection): boolean =>
  section === "claude" || section === "codex" || section === "other";

const makePalette = (color: boolean) => {
  const ink = color ? defaultChalk : new Chalk({ level: 0 });
  return {
    color,
    title: ink.bold.hex("#e8f0ea"),
    border: ink.hex("#4b5a51"),
    accent: ink.bold.hex("#5eea8a"),
    good: ink.hex("#5eea8a"),
    warn: ink.hex("#f5c84b"),
    bad: ink.hex("#f2777a"),
    dim: ink.hex("#8c9a92"),
    faint: ink.hex("#3a443e"),
  };
};

type Palette = ReturnType<typeof makePalette>;

const padding = (text: string, width: number): string => Str.repeat(Math.max(width - Fmt.width(text), 0))(" ");

const fit = (text: string, width: number): string => {
  const cut = Fmt.truncate(text, width);
  return `${cut}${padding(cut, width)}`;
};

const fitRight = (text: string, width: number): string => {
  const cut = Fmt.truncate(text, width, { ellipsis: "" });
  return `${padding(cut, width)}${cut}`;
};

const percent = (value: number): string => `${Math.round(value)}%`;

const leftOf = (window: UsageWindow): number => Math.max(100 - window.usedPercent, 0);

const isAccountWide = (window: UsageWindow): boolean => window.kind === "weekly" || window.kind === "cycle";

const isScoped = (window: UsageWindow): boolean => window.kind === "weekly-scoped" || window.kind === "cycle-scoped";

const windowsOf = (row: AccountRanking): ReadonlyArray<UsageWindow> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    Ok: ({ windows }) => windows,
    NeedsLogin: A.empty<UsageWindow>,
    Failed: A.empty<UsageWindow>,
  });

const hoursUntil = (from: DateTime.Utc, at: DateTime.Utc): number =>
  Math.max((DateTime.toEpochMillis(at) - DateTime.toEpochMillis(from)) / MILLIS_PER_HOUR, 0);

const sessionWindow = (row: AccountRanking): O.Option<UsageWindow> =>
  A.findFirst(windowsOf(row), (window) => window.kind === "session");

const hoursUntilAvailable = (row: AccountRanking, now: DateTime.Utc): O.Option<number> =>
  AccountAvailability.match(row.availability, {
    "session-capped": () =>
      O.flatMap(sessionWindow(row), (window) => O.map(window.resetsAt, (at) => hoursUntil(now, at))),
    "weekly-exhausted": () => row.hoursUntilWeeklyReset,
    ready: O.none<number>,
    unknown: O.none<number>,
    unavailable: O.none<number>,
  });

const identityOf = (row: AccountRanking): O.Option<string> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    Ok: ({ identity }) => identity,
    NeedsLogin: O.none<string>,
    Failed: O.none<string>,
  });

const labelOf = (section: AccountSection, row: AccountRanking): string =>
  section === "supergrok"
    ? (productName[row.usage.account.provider] ?? row.usage.account.provider)
    : section === "kimi"
      ? O.getOrElse(identityOf(row), () => row.usage.account.label)
      : row.usage.account.label;

type Status = readonly [label: string, tone: (text: string) => string];

const statusOf = (row: AccountRanking, palette: Palette): Status =>
  AccountUsageOutcome.match(row.usage.outcome, {
    NeedsLogin: (): Status => ["needs login", palette.bad],
    Failed: (): Status => ["unreadable", palette.warn],
    Ok: (): Status =>
      AccountAvailability.match(row.availability, {
        "weekly-exhausted": (): Status => ["week used up", palette.bad],
        "session-capped": (): Status => ["session full", palette.warn],
        ready: (): Status => ["ready", palette.good],
        unknown: (): Status => ["unknown", palette.warn],
        unavailable: (): Status => ["no credits", palette.bad],
      }),
  });

const barOf = (row: AccountRanking, width: number, palette: Palette): string => {
  const [full, empty] = palette.color ? ["━", "━"] : ["█", "░"];
  return O.match(row.weeklyRemainingPercent, {
    onNone: () => pipe(" ", Str.repeat(width)),
    onSome: (left) => {
      const filled = Math.min(Math.round((left / 100) * width), width);
      const tone = left >= 50 ? palette.good : left >= 20 ? palette.warn : palette.bad;
      return `${tone(pipe(full, Str.repeat(filled)))}${palette.faint(pipe(empty, Str.repeat(width - filled)))}`;
    },
  });
};

const resetOf = (row: AccountRanking): string => {
  const accountWide = A.findFirst(windowsOf(row), isAccountWide);
  const known = O.exists(accountWide, (window) => O.isSome(window.resetsAt));
  return known ? O.match(row.hoursUntilWeeklyReset, { onNone: () => "", onSome: renderHours }) : "";
};

const amount = (unit: CreditBalance["unit"], value: number): string =>
  unit === "usd" ? `$${Math.round(value)}` : `${Math.round(value)}`;

const shortDate = (at: DateTime.Utc): string =>
  DateTime.format(at, { month: "short", day: "numeric", timeZone: "UTC", locale: "en-US" });

const creditOf = (credit: CreditBalance): string =>
  A.join(
    [
      `${amount(credit.unit, credit.remaining)}`,
      ...O.toArray(O.map(credit.limit, (limit) => `of ${amount(credit.unit, limit)}`)),
      credit.label,
      ...O.toArray(O.map(credit.expiresAt, (at) => `(expire ${shortDate(at)})`)),
    ],
    " "
  );

const money = (n: number) => `$${n.toFixed(2)}`;
const billingExpiry = (row: NonNullable<AccountsStatusReport["apiCredits"]>[number]) =>
  row.expiresAt === undefined ? [] : [(row.status === "expired" ? "expired " : "expires ") + shortDate(row.expiresAt)];
const billingDescription = (row: NonNullable<AccountsStatusReport["apiCredits"]>[number]) => {
  if (row.status === "measured") return [];
  if (row.amount === undefined || row.remaining !== undefined) return [row.status];
  const amount = money(row.amount);
  if (row.status === "configured") return [`configured ${amount}`];
  if (row.status === "configured-grant") return [`${amount} grant (configured, balance not readable)`];
  if (row.expiresAt === undefined) return [`${amount} monthly allowance (configured, balance unavailable)`, row.status];
  return [`${amount} configured`, row.status];
};
const billingStatus = (row: NonNullable<AccountsStatusReport["apiCredits"]>[number]) => [
  ...billingDescription(row),
  ...billingExpiry(row),
  ...(row.asOf !== undefined && row.status !== "measured" ? [`last good ${DateTime.formatIso(row.asOf)}`] : []),
];
const LOW_SESSION_PERCENT = 20;

const windowLeft = (row: AccountRanking, name: string, window: UsageWindow): string =>
  row.availability === "unknown"
    ? `${name} was ${percent(leftOf(window))} left`
    : `${name} ${percent(leftOf(window))} left`;

const sessionDetail = (row: AccountRanking, now: DateTime.Utc, palette: Palette): O.Option<string> =>
  O.map(sessionWindow(row), (window) =>
    row.availability !== "unknown" && window.usedPercent >= 100
      ? palette.warn(
          O.match(window.resetsAt, {
            onNone: () => "session full",
            onSome: (at) => `session back in ${renderHours(hoursUntil(now, at))}`,
          })
        )
      : (leftOf(window) < LOW_SESSION_PERCENT ? palette.warn : palette.dim)(windowLeft(row, "session", window))
  );

const otherWindowDetails = (row: AccountRanking): ReadonlyArray<string> => {
  const windows = windowsOf(row);
  const headline = A.findFirst(windows, isAccountWide);
  return A.map(
    A.filter(windows, (window) => isScoped(window) || (isAccountWide(window) && !O.contains(headline, window))),
    (window) =>
      windowLeft(
        row,
        O.getOrElse(window.scope, () => window.kind),
        window
      )
  );
};

const staleDetail = (row: AccountRanking): O.Option<string> =>
  O.flatMap(
    row.reading,
    UsageReading.match({
      Read: O.none<string>,
      Unreadable: O.none<string>,
      Stale: ({ reason }) =>
        O.some(
          StaleReason.match(reason, {
            "too-old": () => "too old to rank",
            "window-reset": () => "a limit reset since then",
          })
        ),
    })
  );

const ageDetail = (row: AccountRanking, palette: Palette): ReadonlyArray<string> =>
  O.match(row.dataAgeHours, {
    onNone: A.empty<string>,
    onSome: (hours) => {
      const stale = staleDetail(row);
      return [
        (O.isSome(stale) ? palette.warn : palette.dim)(`as of ${renderHours(hours)} ago`),
        ...A.map(O.toArray(stale), (text) => palette.dim(text)),
      ];
    },
  });

const lastReadHeadline = (row: AccountRanking): ReadonlyArray<string> =>
  row.availability === "unknown"
    ? A.map(O.toArray(A.findFirst(windowsOf(row), isAccountWide)), (window) =>
        windowLeft(row, window.kind === "cycle" ? "cycle" : "week", window)
      )
    : A.empty<string>();

const limitResetDetail = (count: O.Option<number>, unknownSince: DateTime.Utc | undefined): ReadonlyArray<string> =>
  O.match(count, {
    onNone: () => (unknownSince === undefined ? A.empty<string>() : ["unused limit resets unknown"]),
    onSome: (value) => (value > 0 ? [`${value} limit reset${value === 1 ? "" : "s"} unused`] : A.empty<string>()),
  });

const detailsOf = (row: AccountRanking, now: DateTime.Utc, palette: Palette): ReadonlyArray<string> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    NeedsLogin: ({ detail }) => [palette.dim(detail)],
    Failed: ({ detail }) => [palette.dim(detail)],
    Ok: ({ plan, windows, credits, limitResets, limitResetsUnknownSince, resetDetails }) => [
      ...(row.availability === "unknown" ? ageDetail(row, palette) : A.empty<string>()),
      ...A.map(lastReadHeadline(row), (text) => palette.dim(text)),
      ...O.toArray(sessionDetail(row, now, palette)),
      ...A.map(
        [
          ...(A.isReadonlyArrayEmpty(windows) ? ["no usage reported (idle)"] : A.empty<string>()),
          ...A.map(
            A.filter(
              windows,
              (w) =>
                row.availability !== "unknown" &&
                row.usage.account.provider === "claude" &&
                w.kind === "weekly" &&
                A.some(windows, isScoped)
            ),
            (w) => `week (all models) ${percent(leftOf(w))} left`
          ),
          ...otherWindowDetails(row),
          ...A.map(credits, creditOf),
          ...limitResetDetail(limitResets, limitResetsUnknownSince),
          ...A.map(
            A.filter(resetDetails?.options ?? [], (o) => o.availableCount > 0),
            (o) => `${o.availableCount} ${Str.replace(/ reset$/i, "")(o.label)}`
          ),
          ...(resetDetails?.nextExpiresAt === undefined
            ? []
            : [`next expires ${shortDate(resetDetails.nextExpiresAt)}`]),
          ...O.toArray(O.map(plan, (value) => `plan ${value}`)),
        ],
        (text) => palette.dim(text)
      ),
      ...(row.availability === "unknown" ? A.empty<string>() : ageDetail(row, palette)),
    ],
  });

const SEPARATOR = " · ";

const joinWholePartsThatFit = (parts: ReadonlyArray<string>, width: number): string =>
  A.join(
    A.reduce(parts, { kept: A.empty<string>(), used: 0, full: false }, (state, part) => {
      const used = state.used + (A.isReadonlyArrayEmpty(state.kept) ? 0 : SEPARATOR.length) + Fmt.width(part);
      return state.full || used > width
        ? { ...state, full: true }
        : { kept: A.append(state.kept, part), used, full: false };
    }).kept,
    SEPARATOR
  );

interface Columns {
  readonly bar: number;
  readonly inner: number;
  readonly label: number;
}

const ROW_FIXED_WIDTH = 2 + 1 + 1 + STATUS_WIDTH + 1 + 1 + PERCENT_WIDTH + 1 + RESET_WIDTH;
const MIN_LABEL_WIDTH = 10;

const columnsFor = (width: number, labels: ReadonlyArray<string>): Columns => {
  const inner = width - 4;
  const wanted = Math.min(Math.max(...A.map(labels, Fmt.width), 8) + 2, MAX_LABEL_WIDTH);
  const label = Math.max(Math.min(wanted, inner - ROW_FIXED_WIDTH - MIN_BAR_WIDTH), MIN_LABEL_WIDTH);
  return { inner, label, bar: Math.max(inner - ROW_FIXED_WIDTH - label, MIN_BAR_WIDTH) };
};

const framed = (content: string, columns: Columns, palette: Palette): string =>
  `${palette.border("│")} ${content}${Str.repeat(Math.max(columns.inner - Fmt.width(content), 0))(" ")} ${palette.border("│")}`;

const wrapsDetails = (row: AccountRanking) =>
  row.usage.outcome._tag !== "Ok" ||
  (row.usage.account.provider === "claude" &&
    (row.usage.outcome.resetDetails !== undefined ||
      A.some(row.usage.outcome.windows, isScoped) ||
      A.isReadonlyArrayNonEmpty(row.usage.outcome.credits)));
const splitOversizedPart = (part: string, width: number, lines: Array<string>) => {
  let line = Fmt.width(part) > width ? Fmt.stripControls(part) : part;
  while (Fmt.width(line) > width) {
    const chunk = Fmt.truncate(line, width, { ellipsis: "" });
    lines.push(chunk);
    line = Str.slice(chunk.length)(line);
  }
  return line;
};

const wrapParts = (parts: ReadonlyArray<string>, width: number) => {
  const lines: Array<string> = [];
  let line = "";
  for (const part of parts) {
    const joined = line.length === 0 ? part : line + SEPARATOR + part;
    if (Fmt.width(joined) <= width) {
      line = joined;
      continue;
    }
    if (line.length > 0) lines.push(line);
    line = splitOversizedPart(part, width, lines);
  }
  if (line.length > 0) lines.push(line);
  return lines;
};
const wrapDetails = (
  head: string,
  details: ReadonlyArray<string>,
  columns: Columns,
  palette: Palette,
  indent: string
) => [
  framed(head, columns, palette),
  ...A.map(wrapParts(details, columns.inner - indent.length), (line) => framed(indent + line, columns, palette)),
];
const rowLines = (
  section: AccountSection,
  row: AccountRanking,
  index: number,
  firstReady: O.Option<AccountRanking>,
  columns: Columns,
  now: DateTime.Utc,
  palette: Palette
): ReadonlyArray<string> => {
  const isNext = isRanked(section) && O.exists(firstReady, (ready) => ready === row);
  const marker = isRanked(section)
    ? isNext
      ? palette.accent("▶ ")
      : palette.dim(fit(`${index + 1}`, 2))
    : palette.dim("· ");
  const name = fit(labelOf(section, row), columns.label - 2);
  const signed = row.signedIn ? palette.accent(" ●") : "  ";
  const [status, tone] = statusOf(row, palette);
  const left = O.match(row.weeklyRemainingPercent, {
    onNone: () => "",
    onSome: (value) => `${percent(value)} left`,
  });
  const head = A.join(
    [
      `${marker}${(isNext ? palette.title : (text: string) => text)(name)}${signed}`,
      tone(fit(status, STATUS_WIDTH)),
      ` ${barOf(row, columns.bar, palette)}`,
      fitRight(left, PERCENT_WIDTH),
      palette.dim(fitRight(resetOf(row), RESET_WIDTH)),
    ],
    " "
  );
  const details = detailsOf(row, now, palette);
  const indent = "   ";
  if (wrapsDetails(row)) {
    return wrapDetails(head, details, columns, palette, indent);
  }
  const detailLine = joinWholePartsThatFit(details, columns.inner - indent.length);
  return Str.isEmpty(detailLine)
    ? [framed(head, columns, palette)]
    : [framed(head, columns, palette), framed(`${indent}${detailLine}`, columns, palette)];
};

const panelHint = (
  group: AccountGroup,
  room: number,
  now: DateTime.Utc,
  firstReady: O.Option<AccountRanking>,
  palette: Palette
) => {
  if (group.section === "supergrok")
    return O.map(A.head(group.rows), (row) => palette.dim(Fmt.truncate(row.usage.account.label, room)));
  if (!isRanked(group.section)) return O.none();
  return O.getOrElse(
    O.map(firstReady, (row) => {
      const label = row.usage.account.label;
      if (row.signedIn) return O.some(palette.good(Fmt.truncate(`stay on ${label}`, room)));
      return O.some(
        A.some(group.rows, (other) => other.signedIn)
          ? palette.accent(Fmt.truncate(`switch to ${label}`, room))
          : palette.accent(Fmt.truncate(`use ${label}`, room))
      );
    }),
    () => {
      const soonest = A.reduce(
        A.getSomes(A.map(group.rows, (row) => hoursUntilAvailable(row, now))),
        O.none<number>(),
        (best, hours) => O.some(O.match(best, { onNone: () => hours, onSome: (value) => Math.min(value, hours) }))
      );
      const unknown = A.length(A.filter(group.rows, (row) => row.availability === "unknown"));
      return O.some(
        (unknown > 0 ? palette.warn : palette.bad)(
          joinWholePartsThatFit(
            [
              "none ready",
              ...(unknown > 0 ? [`${unknown} unknown`] : A.empty<string>()),
              ...O.toArray(O.map(soonest, (hours) => `first back in ${renderHours(hours)}`)),
            ],
            room
          )
        )
      );
    }
  );
};

const panelLines = (group: AccountGroup, width: number, now: DateTime.Utc, palette: Palette): ReadonlyArray<string> => {
  const columns = columnsFor(
    width,
    A.map(group.rows, (row) => labelOf(group.section, row))
  );
  const firstReady = A.findFirst(group.rows, (row) => row.availability === "ready");
  const title = ` ${sectionTitle[group.section]} `;
  const hint = O.map(panelHint(group, width - 6 - Str.length(title), now, firstReady, palette), (text) => ` ${text} `);
  const fill = Math.max(width - 4 - Str.length(title) - O.match(hint, { onNone: () => 0, onSome: Fmt.width }), 0);
  const top = `${palette.border("╭─")}${palette.title(title)}${palette.border(Str.repeat(fill)("─"))}${O.getOrElse(hint, () => "")}${palette.border("─╮")}`;
  const bottom = palette.border(`╰${Str.repeat(width - 2)("─")}╯`);
  return [
    top,
    ...A.flatMap(group.rows, (row, index) => rowLines(group.section, row, index, firstReady, columns, now, palette)),
    bottom,
  ];
};

/**
 * Render the report as the accounts board: a title line, a legend, and one
 * panel per provider.
 *
 * **Details**
 *
 * The width is clamped to 64..120 columns. Inside the Claude and Codex panels
 * the account to use next carries `▶`, and the panel's title bar says whether
 * to stay on the signed-in account (`●`) or switch. Percentages always mean
 * quota left.
 *
 * Only the Claude, Codex and Other panels number and rank their rows: their accounts are
 * alternatives to each other. The SuperGrok panel lists three tools on one subscription, and
 * Muse, JetBrains AI and Kimi Code have one login each. A Kimi Code row shows the email the
 * poll read from the profile when it has one, since the proxy stores that login without an
 * identity. An account with no limit data gets a blank bar track, and the reset column stays
 * blank while the account-wide window has no known reset time (an unstarted week). A stale
 * account shows `unknown` with its age first and its last figures in the past tense, never a bar;
 * one whose usage could not be read shows `unreadable` and the reason.
 *
 * **Example** (Render an empty report)
 *
 * ```ts
 * import { AccountsBoardLayout, AccountsStatusReport, renderAccountsBoard } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const report = AccountsStatusReport.make({
 *   schemaVersion: "accounts-status/v3",
 *   generatedAt: DateTime.makeUnsafe(0),
 *   groups: [],
 * })
 * const text = renderAccountsBoard(report, AccountsBoardLayout.make({ width: 80, color: false, status: "" }))
 * console.log(text.includes("no accounts")) // true
 * ```
 *
 * @param report - The ranked report.
 * @param layout - Width, coloring, and the title status text.
 * @returns The board as lines of text.
 * @category formatting
 * @since 0.0.0
 */
export const renderAccountsBoard: {
  (layout: AccountsBoardLayout): (report: AccountsStatusReport) => string;
  (report: AccountsStatusReport, layout: AccountsBoardLayout): string;
} = dual(2, (report: AccountsStatusReport, layout: AccountsBoardLayout): string => {
  const palette = makePalette(layout.color);
  const width = Math.min(Math.max(layout.width, MIN_WIDTH), MAX_WIDTH);
  const status = Str.trimEnd(fit(layout.status, Math.max(width - 11, 0)));
  const heading = `${palette.title(" Accounts")}${Str.isEmpty(status) ? "" : `  ${palette.dim(status)}`}`;
  const legend =
    width >= LONG_LEGEND_WIDTH
      ? palette.dim(
          ` ${palette.accent("▶")} use next   ${palette.accent("●")} signed in to the CLI   bars: weekly or billing-cycle quota left`
        )
      : palette.dim(` ${palette.accent("▶")} use next   ${palette.accent("●")} CLI login   bars: quota left`);
  const credits = A.flatMap(report.apiCredits ?? [], (row) =>
    A.map(
      wrapParts(
        [
          row.label,
          ...(row.remaining === undefined
            ? []
            : [`${money(row.remaining) + (row.amount === undefined ? "" : ` of ${money(row.amount)}`)} left`]),
          ...(row.usd === undefined ? [] : [`USD ${money(row.usd)}`]),
          ...billingStatus(row),
        ],
        width - 2
      ),
      (line) => `  ${line}`
    )
  );
  if (!A.isReadonlyArrayNonEmpty(report.groups) && credits.length === 0) {
    return A.join(
      [
        heading,
        "",
        ...A.map(
          wrapParts(
            [" no accounts: sign in through the proxy (cli-proxy-api --claude-login) or add a snapshot file"],
            width
          ),
          palette.dim
        ),
      ],
      "\n"
    );
  }
  return A.join(
    [
      heading,
      legend,
      ...A.flatMap(report.groups, (group) => panelLines(group, width, report.generatedAt, palette)),
      ...(credits.length === 0 ? [] : ["", palette.title(" API credits"), ...credits]),
    ],
    "\n"
  );
});
