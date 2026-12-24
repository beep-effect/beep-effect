/**
 * The accounts board: one table per provider, with each account on one line and
 * every figure in the same column.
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
import { dual, flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountAvailability, AccountUsageOutcome } from "./Accounts.schemas.ts";
import { accountPlan } from "./AccountsPlan.logic.ts";
import type {
  AccountGroup,
  AccountRanking,
  AccountRef,
  AccountSection,
  AccountsStatusReport,
  CreditBalance,
  UsageWindow,
} from "./Accounts.schemas.ts";
import type { AccountPlan } from "./AccountsPlan.logic.ts";

const $I = $RepoCliId.create("commands/Accounts/Accounts.view");

/**
 * How to draw the board: its width in columns, whether to color it, the status
 * text shown next to the title, and the keys named at the end of that line.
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
  S.Struct({ width: S.Int, color: S.Boolean, status: S.String, keys: S.optionalKey(S.String) }).pipe(
    $I.annoteSchema("AccountsBoardLayout", {
      description: "Width, coloring, title status, and the keys named beside it, of the accounts board.",
    })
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
const LONG_LEGEND_WIDTH = 80;
const MILLIS_PER_HOUR = 3_600_000;
const HOURS_PER_WEEK = 168;
const EXPIRES_SOON_HOURS = 48;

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

const SCREEN_BACKGROUND = "#101513";

const makePalette = (color: boolean) => {
  const ink = color ? defaultChalk : new Chalk({ level: 0 });
  return {
    color: color && defaultChalk.level > 0,
    title: ink.bold.hex("#e8f0ea"),
    text: ink.hex("#e8f0ea"),
    border: ink.hex("#6f8278"),
    accent: ink.bold.hex("#5eea8a"),
    good: ink.hex("#5eea8a"),
    warn: ink.hex("#f5c84b"),
    bad: ink.hex("#ff8a8d"),
    dim: ink.hex("#a7b5ac"),
    faint: ink.hex("#4f5e55"),
  };
};

type Palette = ReturnType<typeof makePalette>;
type Tone = (text: string) => string;

const inkEach = (texts: ReadonlyArray<string>, tone: Tone): ReadonlyArray<string> => A.map(texts, (text) => tone(text));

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

const isScopedSession = (window: UsageWindow): boolean => window.kind === "session" && O.isSome(window.scope);

const onOneLine = flow(Str.replace(/\s+/gu, " "), Fmt.stripControls);

const isScoped = (window: UsageWindow): boolean =>
  window.kind === "weekly-scoped" || window.kind === "cycle-scoped" || isScopedSession(window);

const windowsOf = (row: AccountRanking): ReadonlyArray<UsageWindow> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    Ok: ({ windows }) => windows,
    NeedsLogin: A.empty<UsageWindow>,
    Failed: A.empty<UsageWindow>,
  });

const hoursUntil = (from: DateTime.Utc, at: DateTime.Utc): number =>
  Math.max((DateTime.toEpochMillis(at) - DateTime.toEpochMillis(from)) / MILLIS_PER_HOUR, 0);

const sessionWindow = (row: AccountRanking): O.Option<UsageWindow> =>
  A.findFirst(windowsOf(row), (window) => window.kind === "session" && O.isNone(window.scope));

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

const planOf = (row: AccountRanking): O.Option<AccountPlan> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    Ok: ({ plan }) => O.map(plan, (value) => accountPlan(row.usage.account.provider, onOneLine(value))),
    NeedsLogin: O.none<AccountPlan>,
    Failed: O.none<AccountPlan>,
  });

const shortAccountId = ({ accountId }: AccountRef): ReadonlyArray<string> =>
  accountId === undefined ? [] : [`${Str.slice(0, 6)(onOneLine(accountId))}…`];

const isInPlanTable = (plan: AccountPlan): boolean => O.isSome(plan.weeklySize);

const isClearlyAnotherPlan = (left: O.Option<AccountPlan>, right: O.Option<AccountPlan>): boolean =>
  O.exists(
    O.all([O.filter(left, isInPlanTable), O.filter(right, isInPlanTable)]),
    ([one, other]) => one.name !== other.name
  );

const detailsIfLabelIsShared = (group: AccountGroup, row: AccountRanking): ReadonlyArray<string> => {
  const plan = planOf(row);
  const sharing = A.filter(group.rows, (other) => other !== row && labelOf(group, other) === labelOf(group, row));
  if (A.isReadonlyArrayEmpty(sharing)) return [];
  const planTellsThemApart = A.every(sharing, (other) => isClearlyAnotherPlan(plan, planOf(other)));
  return [
    ...O.toArray(O.map(plan, ({ name }) => name)),
    ...(planTellsThemApart ? [] : shortAccountId(row.usage.account)),
  ];
};

const inParentheses = (details: ReadonlyArray<string>): string =>
  A.isReadonlyArrayEmpty(details) ? "" : ` (${A.join(details, ", ")})`;

const recommendation = (verb: string, group: AccountGroup, row: AccountRanking, room: number): string => {
  const start = `${verb} ${labelOf(group, row)}`;
  const details = detailsIfLabelIsShared(group, row);
  const whole = `${start}${inParentheses(details)}`;
  if (Fmt.width(whole) <= room) return whole;
  const mostSpecific = inParentheses(A.takeRight(details, 1));
  return Fmt.truncate(`${Fmt.truncate(start, room - Fmt.width(mostSpecific))}${mostSpecific}`, room);
};

const productLabel = (group: AccountGroup, { provider, label }: AccountRef): string => {
  const product = productName[provider] ?? provider;
  const logins = A.filter(group.rows, (row) => row.usage.account.provider === provider);
  return logins.length > 1 ? `${product} ${label}` : product;
};

const labelOf = (group: AccountGroup, row: AccountRanking): string =>
  onOneLine(
    group.section === "supergrok" || group.section === "other"
      ? productLabel(group, row.usage.account)
      : group.section === "kimi"
        ? O.getOrElse(identityOf(row), () => row.usage.account.label)
        : row.usage.account.label
  );

type Status = readonly [label: string, tone: Tone];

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

const LOW_PERCENT = 20;
const MOST_NAMES = 3;
const SEPARATOR = " · ";

const isOverAWeekOld = (row: AccountRanking): boolean => O.exists(row.dataAgeHours, (hours) => hours > HOURS_PER_WEEK);

const isOld = (row: AccountRanking): boolean => row.availability === "unknown";

const isSpent = (row: AccountRanking): boolean =>
  row.availability === "weekly-exhausted" ||
  row.availability === "session-capped" ||
  row.availability === "unavailable";

const hasFigures = (row: AccountRanking): boolean => A.isReadonlyArrayNonEmpty(windowsOf(row)) && !isOverAWeekOld(row);

const headlineWindow = (row: AccountRanking): O.Option<UsageWindow> =>
  O.orElse(
    A.findFirst(windowsOf(row), (window) => window.kind === "weekly"),
    () => A.findFirst(windowsOf(row), (window) => window.kind === "cycle")
  );

const windowName = (window: UsageWindow): string =>
  O.match(window.scope, {
    onNone: () => window.kind,
    onSome: (scope) => onOneLine(isScopedSession(window) ? `${scope} session` : scope),
  });

type NamedWindow = readonly [name: string, window: UsageWindow];

const otherWindows = (row: AccountRanking): ReadonlyArray<NamedWindow> => {
  const headline = headlineWindow(row);
  return A.map(
    A.filter(windowsOf(row), (window) => isScoped(window) || (isAccountWide(window) && !O.contains(headline, window))),
    (window) => [windowName(window), window]
  );
};

const nameOf = (group: AccountGroup, row: AccountRanking): string =>
  `${labelOf(group, row)}${inParentheses(detailsIfLabelIsShared(group, row))}`;

interface ScopeColumn {
  readonly name: string;
  readonly width: number;
}

interface Columns {
  readonly bar: number;
  readonly inner: number;
  readonly name: number;
  readonly scopes: number;
}

const GAP = "  ";
const MARKER_WIDTH = 2;
const SIGNED_WIDTH = 2;
const PERCENT_WIDTH = 4;
const CELL_WIDTH = 7;
const FIXED_WIDTH = MARKER_WIDTH + SIGNED_WIDTH + GAP.length + PERCENT_WIDTH + 3 * (GAP.length + CELL_WIDTH);
const MIN_NAME_WIDTH = 16;
const MAX_NAME_WIDTH = 40;
const MIN_BAR_WIDTH = 5;
const MAX_BAR_WIDTH = 30;
const MAX_SCOPE_WIDTH = 12;
const NOTE_INDENT = "    ";
const NOTE_MARK = "  ! ";

const scopeColumnsOf = (group: AccountGroup, room: number): ReadonlyArray<ScopeColumn> => {
  const rows = A.filter(group.rows, hasFigures);
  const names = A.dedupe(A.flatMap(rows, (row) => A.map(otherWindows(row), ([name]) => name)));
  return A.reduce(names, { columns: A.empty<ScopeColumn>(), left: room }, ({ columns, left }, name) => {
    const width = Math.max(Fmt.width(name), PERCENT_WIDTH);
    const used = width + GAP.length;
    return width > MAX_SCOPE_WIDTH || used > left
      ? { columns, left }
      : { columns: A.append(columns, { name, width }), left: left - used };
  }).columns;
};

const scopesWidth = (columns: ReadonlyArray<ScopeColumn>): number =>
  A.reduce(columns, 0, (total, { width }) => total + width + GAP.length);

const columnsFor = (width: number, groups: ReadonlyArray<AccountGroup>): Columns => {
  const inner = width - 4;
  const room = inner - FIXED_WIDTH;
  const scopes = Math.max(0, ...A.map(groups, (group) => scopesWidth(scopeColumnsOf(group, room - MIN_NAME_WIDTH))));
  const widestName = Math.max(
    0,
    ...A.flatMap(groups, (group) => A.map(group.rows, (row) => Fmt.width(nameOf(group, row))))
  );
  const wanted = Math.min(Math.max(widestName, MIN_NAME_WIDTH), MAX_NAME_WIDTH, room - scopes);
  const spare = room - scopes - wanted - 1;
  const bar = spare < MIN_BAR_WIDTH ? 0 : Math.min(spare, MAX_BAR_WIDTH);
  return { inner, scopes, bar, name: room - scopes - (bar === 0 ? 0 : bar + 1) };
};

const hoursText = (hours: number): string => {
  const minutes = Math.floor(hours * 60);
  return minutes < 60 ? `${minutes}m` : hours < 48 ? `${Math.floor(hours)}h` : `${Math.floor(hours / 24)}d`;
};

const readAtOf = (row: AccountRanking): O.Option<DateTime.Utc> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    Ok: ({ asOf }) => O.orElse(asOf, () => row.usage.polledAt),
    NeedsLogin: O.none<DateTime.Utc>,
    Failed: O.none<DateTime.Utc>,
  });

const readCell = (row: AccountRanking, now: DateTime.Utc, palette: Palette): string => {
  const ageText = (hours: number) =>
    isOld(row) ? `${hoursText(hours)} old` : hours * 60 < 1 ? "now" : `${hoursText(hours)} ago`;
  const text = O.match(readAtOf(row), { onNone: () => "-", onSome: (at) => ageText(hoursUntil(at, now)) });
  return (isOld(row) ? palette.warn : palette.dim)(fitRight(text, CELL_WIDTH));
};

const barTone = (left: number, palette: Palette): Tone =>
  left >= 50 ? palette.good : left >= LOW_PERCENT ? palette.warn : palette.bad;

const barOf = (row: AccountRanking, left: number, width: number, palette: Palette): string => {
  const tone = isOld(row) ? palette.dim : barTone(left, palette);
  const [full, empty] = palette.color ? ["━", "━"] : [isOld(row) ? "▒" : "█", "░"];
  const filled = Math.min(Math.round((left / 100) * width), width);
  return `${tone(pipe(full, Str.repeat(filled)))}${palette.faint(pipe(empty, Str.repeat(width - filled)))}`;
};

const percentCell = (row: AccountRanking, window: O.Option<UsageWindow>, width: number, palette: Palette): string =>
  O.match(O.map(window, leftOf), {
    onNone: () => palette.dim(fitRight("-", width)),
    onSome: (left) => {
      const tone = isOld(row)
        ? palette.dim
        : left <= 0
          ? palette.bad
          : left < LOW_PERCENT
            ? palette.warn
            : palette.text;
      return tone(fitRight(percent(left), width));
    },
  });

const weekCell = (row: AccountRanking, columns: Columns, palette: Palette): string => {
  const headline = headlineWindow(row);
  const figure = percentCell(row, headline, PERCENT_WIDTH, palette);
  if (columns.bar === 0) return figure;
  const bar = O.match(O.map(headline, leftOf), {
    onNone: () => Str.repeat(columns.bar)(" "),
    onSome: (left) => barOf(row, left, columns.bar, palette),
  });
  return `${bar} ${figure}`;
};

const resetCell = (row: AccountRanking, now: DateTime.Utc, palette: Palette): string =>
  O.match(
    O.flatMap(headlineWindow(row), (window) => window.resetsAt),
    {
      onNone: () => palette.dim(fitRight("-", CELL_WIDTH)),
      onSome: (at) =>
        DateTime.isGreaterThan(at, now)
          ? (isOld(row) ? palette.dim : palette.text)(fitRight(renderHours(hoursUntil(now, at)), CELL_WIDTH))
          : palette.warn(fitRight("passed", CELL_WIDTH)),
    }
  );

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

type OkOutcome = (typeof AccountUsageOutcome.cases.Ok)["Type"];

const okOf = (row: AccountRanking): O.Option<OkOutcome> =>
  row.usage.outcome._tag === "Ok" ? O.some(row.usage.outcome) : O.none();

const limitResetKinds = (details: OkOutcome["resetDetails"]): string => {
  const kinds = A.map(
    A.filter(details?.options ?? [], (option) => option.availableCount > 0),
    (option) =>
      `${option.availableCount > 1 ? `${option.availableCount} ` : ""}${Str.replace(/ reset$/i, "")(onOneLine(option.label))}`
  );
  return A.match(kinds, { onEmpty: () => "", onNonEmpty: (names) => ` (${A.join(names, ", ")})` });
};

const isWithin =
  (now: DateTime.Utc, hours: number) =>
  (at: DateTime.Utc): boolean =>
    DateTime.isGreaterThan(at, now) && hoursUntil(now, at) < hours;

// decision: accounts-board-is-a-table
const limitResetNotes = (
  row: AccountRanking,
  { limitResets, resetDetails }: OkOutcome,
  now: DateTime.Utc
): ReadonlyArray<string> => {
  const count = O.getOrElse(limitResets, () => 0);
  const expiry = O.fromUndefinedOr(resetDetails?.nextExpiresAt);
  const isExpired = O.exists(expiry, DateTime.isLessThanOrEqualTo(now));
  const isWorthUsing = O.exists(expiry, isWithin(now, EXPIRES_SOON_HOURS)) || isSpent(row);
  if (count <= (isExpired ? 1 : 0) || !isWorthUsing) return [];
  const until = O.map(
    expiry,
    (at) =>
      `${count > 1 ? "first reset" : "reset"} ${isExpired ? "expired" : `expires in ${renderHours(hoursUntil(now, at))}`}`
  );
  return [`${count} limit reset${count === 1 ? "" : "s"} unused${limitResetKinds(resetDetails)}`, ...O.toArray(until)];
};

const isWorthShowing =
  (row: AccountRanking, now: DateTime.Utc) =>
  (credit: CreditBalance): boolean =>
    A.isReadonlyArrayEmpty(windowsOf(row)) ||
    ((credit.remaining > 0 || O.isSome(credit.limit)) &&
      (isSpent(row) || O.exists(credit.expiresAt, isWithin(now, HOURS_PER_WEEK))));

const sessionNotes = (row: AccountRanking, now: DateTime.Utc): ReadonlyArray<string> =>
  row.availability === "session-capped"
    ? [
        O.match(
          O.flatMap(sessionWindow(row), (window) => window.resetsAt),
          {
            onNone: () => "session full",
            onSome: (at) => `session full, back in ${renderHours(hoursUntil(now, at))}`,
          }
        ),
      ]
    : [];

const proxyProviders = HashSet.make("grok", "muse", "kimi");
const t3Providers = HashSet.make("claude", "codex", "cursor", "antigravity");

const liveSourceAdvice = (provider: string): string =>
  HashSet.has(t3Providers, provider)
    ? "no live source here: add this account to T3 Code with usage access"
    : HashSet.has(proxyProviders, provider)
      ? "no live source here: sign this account in to the proxy"
      : "no live source: its collector file has not been updated";

const oldReadingNotes = (row: AccountRanking): ReadonlyArray<string> =>
  isOld(row)
    ? [
        ...(!isOverAWeekOld(row) &&
        O.exists(row.reading, (reading) => reading._tag === "Stale" && reading.reason === "window-reset")
          ? ["a limit has reset since this reading"]
          : []),
        ...(row.usage.lastFailure === undefined ? [] : [`last read failed: ${row.usage.lastFailure}`]),
        ...(row.usage.collectorOnly === true ? [liveSourceAdvice(row.usage.account.provider)] : []),
      ]
    : [];

const notesOf = (row: AccountRanking, now: DateTime.Utc): ReadonlyArray<string> =>
  O.match(okOf(row), {
    onNone: A.empty<string>,
    onSome: (ok) => [
      ...sessionNotes(row, now),
      ...(row.availability === "unavailable" ? ["no credits left"] : []),
      ...(isOverAWeekOld(row) ? [] : limitResetNotes(row, ok, now)),
      ...(hasFigures(row) ? A.map(A.filter(ok.credits, isWorthShowing(row, now)), creditOf) : []),
      ...oldReadingNotes(row),
    ],
  });

const planDetail = (row: AccountRanking): ReadonlyArray<string> =>
  O.toArray(O.map(planOf(row), ({ name }) => `plan ${name}`));

const messageOf = (row: AccountRanking, now: DateTime.Utc): ReadonlyArray<string> =>
  AccountUsageOutcome.match(row.usage.outcome, {
    NeedsLogin: ({ detail }) => [detail],
    Failed: ({ detail }) => [detail],
    Ok: (ok) => [
      ...O.match(row.dataAgeHours, {
        onNone: A.empty<string>,
        onSome: (hours) => (isOld(row) ? [`last read ${hoursText(hours)} ago`] : []),
      }),
      ...(isOverAWeekOld(row)
        ? []
        : [
            ...(A.isReadonlyArrayEmpty(ok.windows) ? ["no usage reported (idle)"] : []),
            ...A.map(A.filter(ok.credits, isWorthShowing(row, now)), creditOf),
          ]),
      ...planDetail(row),
    ],
  });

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

const framed = (content: string, columns: Columns, palette: Palette): string =>
  `${palette.border("│")} ${content}${Str.repeat(Math.max(columns.inner - Fmt.width(content), 0))(" ")} ${palette.border("│")}`;

const splitOversizedPart = (part: string, width: number, lines: Array<string>) => {
  let line = part;
  while (Fmt.width(line) > width) {
    const chunk = Fmt.truncate(line, width, { ellipsis: "" });
    const wordEnd = Str.lastIndexOf(" ")(Str.slice(0, chunk.length + 1)(line));
    const end = O.getOrElse(
      O.filter(wordEnd, (index) => index > 0),
      () => chunk.length
    );
    lines.push(Str.slice(0, end)(line));
    line = Str.trimStart(Str.slice(end)(line));
  }
  return line;
};

const wrapParts = (parts: ReadonlyArray<string>, width: number) => {
  const lines: Array<string> = [];
  let line = "";
  for (const part of A.map(parts, onOneLine)) {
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

const noteLines = (
  parts: ReadonlyArray<string>,
  mark: string,
  tone: Tone,
  columns: Columns,
  palette: Palette
): ReadonlyArray<string> =>
  A.map(wrapParts(parts, columns.inner - NOTE_INDENT.length), (line, index) =>
    framed(tone(`${index === 0 ? mark : NOTE_INDENT}${line}`), columns, palette)
  );

const figuresOf = (
  row: AccountRanking,
  scopeColumns: ReadonlyArray<ScopeColumn>,
  columns: Columns,
  now: DateTime.Utc,
  palette: Palette
): string => {
  const windows = otherWindows(row);
  const scopes = A.map(scopeColumns, ({ name, width }) =>
    percentCell(
      row,
      O.map(
        A.findFirst(windows, ([other]) => other === name),
        ([, window]) => window
      ),
      width,
      palette
    )
  );
  const unused = Str.repeat(columns.scopes - scopesWidth(scopeColumns))(" ");
  return `${A.join(
    [weekCell(row, columns, palette), percentCell(row, sessionWindow(row), CELL_WIDTH, palette), ...scopes],
    GAP
  )}${unused}${GAP}${resetCell(row, now, palette)}${GAP}${readCell(row, now, palette)}`;
};

const headerLine = (
  group: AccountGroup,
  scopeColumns: ReadonlyArray<ScopeColumn>,
  columns: Columns,
  palette: Palette
): ReadonlyArray<string> => {
  const rows = A.filter(group.rows, hasFigures);
  if (A.isReadonlyArrayEmpty(rows)) return [];
  const kinds = A.dedupe(A.map(A.getSomes(A.map(rows, headlineWindow)), (window) => window.kind));
  const weekWidth = columns.bar === 0 ? PERCENT_WIDTH : columns.bar + 1 + PERCENT_WIDTH;
  const span = A.contains(kinds, "cycle") ? (kinds.length > 1 ? "QUOTA" : "CYCLE") : "WEEK";
  const week = columns.bar === 0 ? "LEFT" : `${span} LEFT`;
  const cells = A.join(
    [
      fit(week, weekWidth),
      fitRight("SESSION", CELL_WIDTH),
      ...A.map(scopeColumns, ({ name, width }) => fitRight(Str.toUpperCase(name), width)),
    ],
    GAP
  );
  const unused = Str.repeat(columns.scopes - scopesWidth(scopeColumns))(" ");
  const start = fit(`${Str.repeat(MARKER_WIDTH)(" ")}ACCOUNT`, MARKER_WIDTH + columns.name + SIGNED_WIDTH);
  const end = `${GAP}${fitRight("RESETS", CELL_WIDTH)}${GAP}${fitRight("READ", CELL_WIDTH)}`;
  return [framed(palette.dim(`${start}${GAP}${cells}${unused}${end}`), columns, palette)];
};

const rowLines = (
  group: AccountGroup,
  row: AccountRanking,
  firstReady: O.Option<AccountRanking>,
  scopeColumns: ReadonlyArray<ScopeColumn>,
  columns: Columns,
  now: DateTime.Utc,
  palette: Palette
): ReadonlyArray<string> => {
  const isNext = isRanked(group.section) && O.exists(firstReady, (ready) => ready === row);
  const name = nameOf(group, row);
  const start = `${isNext ? palette.accent("▶ ") : "  "}${(isNext ? palette.title : palette.text)(fit(name, columns.name))}${
    row.signedIn ? palette.accent(" ●") : "  "
  }${GAP}`;
  const cutName = Fmt.width(name) > columns.name ? [name] : [];
  const notes = noteLines(notesOf(row, now), NOTE_MARK, palette.warn, columns, palette);
  if (hasFigures(row)) {
    const shown = A.map(scopeColumns, (column) => column.name);
    const unshown = A.map(
      A.filter(otherWindows(row), ([other]) => !A.contains(shown, other)),
      ([other, window]) => `${other} ${isOld(row) ? "was " : ""}${percent(leftOf(window))} left`
    );
    return [
      framed(`${start}${figuresOf(row, scopeColumns, columns, now, palette)}`, columns, palette),
      ...noteLines([...cutName, ...unshown], NOTE_INDENT, palette.dim, columns, palette),
      ...notes,
    ];
  }
  const [status, tone] = statusOf(row, palette);
  const message = A.map(messageOf(row, now), onOneLine);
  const beside = A.join(message, SEPARATOR);
  const fits = Fmt.width(start) + Fmt.width(status) + GAP.length + Fmt.width(beside) <= columns.inner;
  return [
    framed(`${start}${tone(status)}${fits ? `${GAP}${palette.dim(beside)}` : ""}`, columns, palette),
    ...noteLines([...cutName, ...(fits ? [] : message)], NOTE_INDENT, palette.dim, columns, palette),
    ...notes,
  ];
};

const panelHint = (
  group: AccountGroup,
  room: number,
  now: DateTime.Utc,
  firstReady: O.Option<AccountRanking>,
  palette: Palette
) => {
  if (group.section === "supergrok")
    return O.map(
      O.orElse(
        A.findFirst(group.rows, (row) => Str.includes("@")(row.usage.account.label)),
        () => A.head(group.rows)
      ),
      (row) => palette.dim(Fmt.truncate(onOneLine(row.usage.account.label), room))
    );
  if (!isRanked(group.section)) return O.none();
  return O.getOrElse(
    O.map(firstReady, (row) => {
      if (row.signedIn) return O.some(palette.good(recommendation("stay on", group, row, room)));
      const verb = A.some(group.rows, (other) => other.signedIn) ? "switch to" : "use";
      return O.some(palette.accent(recommendation(verb, group, row, room)));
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

const panelLines = (
  group: AccountGroup,
  columns: Columns,
  width: number,
  now: DateTime.Utc,
  palette: Palette
): ReadonlyArray<string> => {
  const scopeColumns = scopeColumnsOf(group, columns.scopes);
  const firstReady = A.findFirst(group.rows, (row) => row.availability === "ready");
  const title = ` ${sectionTitle[group.section]} `;
  const hint = O.map(panelHint(group, width - 6 - Str.length(title), now, firstReady, palette), (text) => ` ${text} `);
  const fill = Math.max(width - 4 - Str.length(title) - O.match(hint, { onNone: () => 0, onSome: Fmt.width }), 0);
  const top = `${palette.border("╭─")}${palette.title(title)}${palette.border(Str.repeat(fill)("─"))}${O.getOrElse(hint, () => "")}${palette.border("─╮")}`;
  const bottom = palette.border(`╰${Str.repeat(width - 2)("─")}╯`);
  return [
    top,
    ...headerLine(group, scopeColumns, columns, palette),
    ...A.flatMap(group.rows, (row) => rowLines(group, row, firstReady, scopeColumns, columns, now, palette)),
    bottom,
  ];
};

const headingOf = (layout: AccountsBoardLayout, width: number, palette: Palette): string => {
  const { keys = "" } = layout;
  const status = onOneLine(layout.status);
  const title = " Accounts";
  const taken = title.length + (Str.isEmpty(keys) ? 0 : Fmt.width(keys) + GAP.length + 1);
  const room = Math.max(width - taken - GAP.length, 0);
  const whole = joinWholePartsThatFit(Str.split(status, SEPARATOR), room);
  const shown = Str.isEmpty(whole) ? Fmt.truncate(status, room) : whole;
  const start = `${palette.title(title)}${Str.isEmpty(shown) ? "" : `${GAP}${palette.text(shown)}`}`;
  return Str.isEmpty(keys)
    ? start
    : `${start}${Str.repeat(Math.max(width - Fmt.width(start) - Fmt.width(keys) - 1, 1))(" ")}${palette.dim(keys)}`;
};

const legendOf = (width: number, palette: Palette): string => {
  const next = `${palette.accent("▶")}${palette.dim(" use next")}`;
  const signedIn = palette.accent("●");
  return width >= LONG_LEGEND_WIDTH
    ? ` ${next}   ${signedIn}${palette.dim(" signed in to the CLI   % = quota left   ")}${palette.warn("old")}${palette.dim(" = not ranked")}`
    : ` ${next}   ${signedIn}${palette.dim(" signed in   % = quota left   ")}${palette.warn("old")}${palette.dim(" = not ranked")}`;
};

const isUnreadSince =
  (askedAt: DateTime.Utc) =>
  (row: AccountRanking): boolean =>
    AccountUsageOutcome.match(row.usage.outcome, {
      Ok: () => O.exists(readAtOf(row), DateTime.isLessThan(askedAt)),
      NeedsLogin: () => false,
      Failed: ({ reason = "read-failed" }) => reason === "read-failed",
    });

const isFromT3 = (row: AccountRanking): boolean =>
  isOld(row) &&
  (row.usage.account.origin === "t3" ||
    (HashSet.has(t3Providers, row.usage.account.provider) &&
      row.usage.account.otherSources !== undefined &&
      row.usage.collectorOnly !== true &&
      row.usage.lastFailure === undefined));

const t3RefreshLines = (
  { generatedAt, groups, t3Refresh }: AccountsStatusReport,
  width: number,
  palette: Palette
): ReadonlyArray<string> => {
  if (t3Refresh?.failure === undefined) return [];
  const isWaiting = P.and(isFromT3, isUnreadSince(t3Refresh.askedAt));
  const waiting = A.flatMap(groups, (group) =>
    A.map(A.filter(group.rows, isWaiting), (row) => `${sectionTitle[group.section]} ${nameOf(group, row)}`)
  );
  if (A.isReadonlyArrayEmpty(waiting)) return [];
  const hours = hoursUntil(t3Refresh.askedAt, generatedAt);
  const when = hours * 60 < 1 ? "" : ` ${hoursText(hours)} ago`;
  const more = A.length(waiting) - MOST_NAMES;
  const names = `${A.join(A.take(waiting, MOST_NAMES), ", ")}${more > 0 ? ` and ${more} more` : ""}`;
  return A.map(wrapParts([`Asked T3 Code${when} about ${names}: ${t3Refresh.failure}`], width - 2), (line) =>
    palette.warn(` ${line}`)
  );
};

/**
 * Render the report as the accounts board: a title line, a legend, and one
 * table per provider.
 *
 * **Details**
 *
 * The width is clamped to 64..120 columns. Every account has one line, and a figure has the same
 * column in every panel: the week or billing cycle, the session, any model limit, when that week
 * or cycle resets, and when the figures were read. Percentages always mean quota left. A second line appears only
 * for something to act on, such as a limit reset about to expire, or for a name or model limit
 * that did not fit. The plan and credits that need no action are in the JSON report.
 *
 * Inside the Claude and Codex panels the account to use next carries `▶`, and the panel's title
 * says whether to stay on the signed-in account (`●`) or switch. Rows are in rank order. Only the
 * Claude, Codex and Other panels rank theirs: those accounts are alternatives to each other. The
 * SuperGrok panel lists three tools on one subscription. Several accounts under one name show
 * their plan or account id beside it. A Kimi Code row shows the email the poll read from the
 * profile when it has one, since the proxy stores that login without an identity.
 *
 * A reading too old to rank keeps its figures in their columns, dimmed, with its age in amber.
 * A reading over a week old shows its age, its plan and, when known, why no newer one arrived, but
 * no figures. An account without figures shows its status and the reason instead.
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
  const heading = headingOf(layout, width, palette);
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
      (line) => palette.text(`  ${line}`)
    )
  );
  if (!A.isReadonlyArrayNonEmpty(report.groups) && credits.length === 0) {
    return A.join(
      [
        heading,
        "",
        ...inkEach(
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
  const columns = columnsFor(width, report.groups);
  return A.join(
    [
      heading,
      legendOf(width, palette),
      ...t3RefreshLines(report, width, palette),
      ...A.flatMap(report.groups, (group) => panelLines(group, columns, width, report.generatedAt, palette)),
      ...(credits.length === 0 ? [] : ["", palette.title(" API credits"), ...credits]),
    ],
    "\n"
  );
});

const waitingNames: Readonly<Record<string, string>> = { ...sectionTitle, ...productName, t3: "T3 Code" };

/**
 * Say in words which providers a refresh still waits for.
 *
 * **Example** (Two logins of one provider)
 *
 * ```ts
 * import { waitingForText } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(waitingForText(["codex", "codex", "t3"])) // "waiting for Codex ×2, T3 Code"
 * ```
 *
 * @param waiting - One provider name per login that has not answered, and `t3` for T3 Code.
 * @returns The status text, or an empty string when nobody is waited for.
 * @category formatting
 * @since 0.0.0
 */
export const waitingForText = (waiting: ReadonlyArray<string>): string => {
  const names = A.map(A.dedupe(waiting), (provider) => {
    const count = A.length(A.filter(waiting, (other) => other === provider));
    return `${waitingNames[provider] ?? provider}${count > 1 ? ` ×${count}` : ""}`;
  });
  return A.isReadonlyArrayEmpty(names) ? "" : `waiting for ${A.join(names, ", ")}`;
};

interface ScreenInk {
  readonly paint: string;
  readonly text: Tone;
  readonly unpaint: string;
}

/**
 * The live screen's own colors: a solid dark background behind every cell.
 *
 * **Details**
 *
 * The opening code sets the background the terminal then erases with, so clearing a line paints
 * it too. Both codes are empty when color is off, which leaves the terminal as it is.
 *
 * **Example** (Paint a line)
 *
 * ```ts
 * import { accountsScreenInk } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsScreenInk().paint.endsWith("m") || accountsScreenInk().paint === "") // true
 * ```
 *
 * @returns The code that turns the background on, the one that turns it off, and the ink for plain text.
 * @category formatting
 * @since 0.0.0
 */
export const accountsScreenInk = (): ScreenInk => {
  const [paint = "", unpaint = ""] = Str.split("x")(defaultChalk.bgHex(SCREEN_BACKGROUND)("x"));
  return { paint, text: makePalette(true).text, unpaint };
};
