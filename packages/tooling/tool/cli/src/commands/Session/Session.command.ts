/**
 * `beep session`: the workstation session ledger commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { MemoryStatsLive, QualitySchedulerLive } from "../../internal/repo-run/QualityScheduler.ts";
import { readGoalCloseoutViews } from "../Goals/Completion.ts";
import { renderGoalCloseoutView } from "../Goals/Goals.schemas.ts";
import { HOT_PARCELS_TIMEOUT, printHotParcels } from "../Palantiri/Palantiri.hot.ts";
import { layerPalantiriRuntime } from "../Palantiri/Palantiri.runtime.ts";
import { layerPalantiriSourcesHot } from "../Palantiri/Palantiri.service.ts";
import { PrNumber } from "../Yeet/internal/Provenance.ts";
import { sessionContinuityCommand } from "./Continuity.command.ts";
import { sessionHandoffCommand } from "./Handoff.command.ts";
import { layerSessionPresenceStoreLive, recordPresence } from "./Presence.service.ts";
import { sessionRegisterCommand } from "./Register.command.ts";
import { sessionRehomeCommand } from "./Rehome.command.ts";
import { sessionPresenceCommand, sessionResolveCommand } from "./Resolve.command.ts";
import { sessionRulingCommand } from "./Rulings.command.ts";
import { reportSessionFailure, SessionLedgerError, sessionUsageError } from "./Session.errors.ts";
import {
  openSessionRows,
  SessionLedgerState,
  SessionOpenReport,
  SessionOpenReportJson,
  SessionRole,
  sessionOrchestrator,
} from "./Session.schemas.ts";
import {
  layerSessionLedgerLive,
  noteSession,
  noteVanishedCheckout,
  SessionLedger,
  sessionCheckoutFacts,
} from "./SessionLedger.service.ts";
import type { SessionLedgerRow } from "./Session.schemas.ts";

const decodeState = S.decodeUnknownResult(SessionLedgerState);
const decodePrNumber = S.decodeUnknownResult(PrNumber);
const decodeRole = S.decodeUnknownResult(SessionRole);

/**
 * The first line of `session open`: who holds the orchestrator role.
 *
 * **Example** (Nobody holds the role)
 *
 * ```ts
 * import { renderSessionOrchestrator } from "@beep/repo-cli/test/Session"
 * import * as O from "effect/Option"
 *
 * console.log(renderSessionOrchestrator(O.none()).startsWith("[session] orchestrator: none recorded")) // true
 * ```
 *
 * @param holder - The newest open row claiming the role, if any.
 * @returns One line naming the holder, its lane and since when.
 * @category formatting
 * @since 0.0.0
 */
export const renderSessionOrchestrator = (holder: O.Option<SessionLedgerRow>): string =>
  O.match(holder, {
    onNone: () => "[session] orchestrator: none recorded (take the role with `session note --role orchestrator`)",
    onSome: (row) =>
      `[session] orchestrator: ${row.lane} (${row.branch}) session ${O.getOrElse(row.sessionId, () => "unknown")} since ${DateTime.formatIso(row.recordedAt)}`,
  });

/**
 * Render one live row as the operator reads it.
 *
 * **Example** (Render a row)
 *
 * ```ts
 * import { CheckoutRepository, renderSessionRow, SessionLedgerRow } from "@beep/repo-cli/test/Session"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const row = SessionLedgerRow.make({
 *   schemaVersion: "session-ledger/v1",
 *   repository: CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" }),
 *   clone: "/work/beep-effect",
 *   checkout: "/work/beep-effect-worktrees/lane",
 *   lane: "lane",
 *   branch: "feat/lane",
 *   state: "blocked",
 *   next: "operator merges",
 *   summary: O.some("PR is green"),
 *   pr: O.some(12),
 *   harness: "codex",
 *   sessionId: O.none(),
 *   recordedAt: DateTime.makeUnsafe(0),
 * })
 * console.log(renderSessionRow(row).split("\n")[0]) // "- blocked lane (feat/lane, PR #12) 1970-01-01T00:00:00.000Z by codex"
 * ```
 *
 * @param row - A ledger row.
 * @returns Two or three report lines.
 * @category formatting
 * @since 0.0.0
 */
export const renderSessionRow = (row: SessionLedgerRow): string =>
  A.join(
    [
      `- ${row.state} ${row.lane} (${row.branch}${O.match(row.pr, { onNone: () => "", onSome: (pr) => `, PR #${pr}` })}) ${DateTime.formatIso(row.recordedAt)} by ${row.harness}${O.match(row.role, { onNone: () => "", onSome: (role) => ` [${role}]` })}`,
      `  next: ${row.next}`,
      ...O.match(row.summary, { onNone: A.empty<string>, onSome: (summary) => [`  summary: ${summary}`] }),
      `  checkout: ${row.checkout}`,
    ],
    "\n"
  );

const stateFlag = Flag.String("state").pipe(
  Flag.withDefault("open"),
  Flag.withDescription("Where this session stands: open, blocked, or done")
);
const nextFlag = Flag.String("next").pipe(
  Flag.withDescription("The one-line next step a resuming session should take")
);
const summaryFlag = Flag.String("summary").pipe(Flag.optional, Flag.withDescription("What landed, in one line"));
const prFlag = Flag.Int("pr").pipe(Flag.optional, Flag.withDescription("The pull request this checkout carries"));
const checkoutFlag = Flag.String("checkout").pipe(
  Flag.optional,
  Flag.withDescription(
    "Note a checkout that no longer exists (a lane a harness deleted) from any checkout of the repository; it must have a live row"
  )
);
const roleFlag = Flag.String("role").pipe(
  Flag.optional,
  Flag.withDescription("Fleet role this session holds: orchestrator (the one coordinating session) or member")
);
const jsonFlag = Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Emit the report as JSON"));

/**
 * `beep session note`: append where this session stopped.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { sessionNoteCommand } from "@beep/repo-cli/test/Session"
 *
 * console.log(sessionNoteCommand.name) // "note"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const sessionNoteCommand = Command.make(
  "note",
  { state: stateFlag, next: nextFlag, summary: summaryFlag, pr: prFlag, role: roleFlag, checkout: checkoutFlag },
  Effect.fn(function* ({ state, next, summary, pr, role, checkout }) {
    const program = Effect.gen(function* () {
      const decodedState = decodeState(state);
      if (decodedState._tag === "Failure") {
        return yield* sessionUsageError(
          `--state must be one of ${A.join(SessionLedgerState.literals, ", ")}; got "${state}".`
        );
      }
      if (Str.isEmpty(Str.trim(next))) {
        return yield* sessionUsageError("--next must say what a resuming session should do.");
      }
      const prNumber = O.flatMap(pr, (value) => {
        const decoded = decodePrNumber(value);
        return decoded._tag === "Success" ? O.some(decoded.success) : O.none();
      });
      if (O.isSome(pr) && O.isNone(prNumber)) {
        return yield* sessionUsageError(`--pr must be a positive integer; got ${pr.value}.`);
      }
      const decodedRole = O.map(role, decodeRole);
      const roleValue = O.flatMap(decodedRole, Result.getSuccess);
      if (O.isSome(role) && O.isNone(roleValue)) {
        return yield* sessionUsageError(
          `--role must be one of ${A.join(SessionRole.literals, ", ")}; got "${role.value}".`
        );
      }
      const note = {
        role: roleValue,
        cwd: process.cwd(),
        state: decodedState.success,
        next: Str.trim(next),
        summary: O.map(summary, Str.trim),
        pr: prNumber,
      };
      const row = yield* O.match(checkout, {
        onNone: () => noteSession(note),
        onSome: (target) => noteVanishedCheckout({ ...note, checkout: target }),
      });
      // Presence rides every note, best effort, so a session that never ran a
      // start hook still records its routes.
      yield* sessionCheckoutFacts(process.cwd()).pipe(Effect.flatMap(recordPresence), Effect.ignore);
      yield* Console.log(
        `[session] noted ${row.state}${O.match(row.role, { onNone: () => "", onSome: (value) => ` [${value}]` })} for ${row.lane} (${row.branch}): ${row.next}`
      );
    });
    yield* reportSessionFailure(program);
  })
).pipe(
  Command.withDescription("Append where this session stopped and what comes next to the workstation ledger"),
  Command.provide(Layer.mergeAll(layerSessionLedgerLive, layerSessionPresenceStoreLive))
);

/**
 * `beep session open`: the live rows for this repository, newest first,
 * then (in text mode) the hot Palantiri parcels: account headroom, lane reds
 * and host pressure, each one line with its freshness, read within 2 seconds.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { sessionOpenCommand } from "@beep/repo-cli/test/Session"
 *
 * console.log(sessionOpenCommand.name) // "open"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const sessionOpenCommand = Command.make(
  "open",
  { json: jsonFlag },
  Effect.fn(function* ({ json }) {
    const program = Effect.gen(function* () {
      const facts = yield* sessionCheckoutFacts(process.cwd());
      const ledger = yield* SessionLedger;
      const list1 = yield* ledger.list(facts.repository);
      const rows = openSessionRows(list1);
      const goalCloseouts = yield* readGoalCloseoutViews(facts.checkout);
      if (json) {
        const report = SessionOpenReport.make({
          schemaVersion: "session-open/v1",
          repository: facts.repository,
          rows,
          goalCloseouts,
        });
        const encoded = yield* SessionOpenReportJson.encode(report).pipe(
          Effect.mapError((cause) =>
            SessionLedgerError.make({ reason: "decode", message: "Failed to encode the session report.", cause })
          )
        );
        // One document on the console, like the other `--json` surfaces that
        // automation decodes as a whole.
        yield* Console.log(encoded);
        return;
      }
      // One line per committed closeout still worth a look: not verified in this
      // clone, or verified with a final merged inside the closeout window.
      yield* Effect.forEach(
        goalCloseouts,
        (view) => Console.log(`[session:goal] ${view.packet}: ${renderGoalCloseoutView(view)}`),
        { concurrency: 1, discard: true }
      );
      if (!A.isReadonlyArrayNonEmpty(rows)) {
        yield* Console.log(
          `[session] no live sessions recorded for ${facts.repository.owner}/${facts.repository.name}`
        );
        return;
      }
      yield* Console.log(
        `[session] ${A.length(rows)} live session(s) for ${facts.repository.owner}/${facts.repository.name}:`
      );
      yield* sessionOrchestrator(rows).pipe(renderSessionOrchestrator, Console.log);
      yield* Effect.forEach(rows, (row) => Console.log(renderSessionRow(row)), { concurrency: 1, discard: true });
    });
    yield* reportSessionFailure(program);
    // The hot parcels follow the ledger rows in text mode; the block is
    // bounded in time and never fails the command. Its sources bring their
    // own memory reader, admission scheduler and HTTP client, so `session
    // open` needs nothing more than the ledger does.
    if (!json) {
      yield* layerPalantiriSourcesHot.pipe(
        Layer.provide(Layer.mergeAll(MemoryStatsLive, QualitySchedulerLive, FetchHttpClient.layer)),
        layerPalantiriRuntime(Layer.empty),
        printHotParcels(HOT_PARCELS_TIMEOUT)
      );
    }
  })
).pipe(
  Command.withDescription("List where every session on this machine stopped in this repository"),
  Command.provide(layerSessionLedgerLive)
);

/**
 * `beep session`: the session ledger command family.
 *
 * **Example** (Read the family name)
 *
 * ```ts
 * import { sessionCommand } from "@beep/repo-cli/test/Session"
 *
 * console.log(sessionCommand.name) // "session"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const sessionCommand = Command.make("session", {}, () =>
  Console.log(
    A.join(
      [
        "Session commands:",
        '- bun run beep session note --state <open|blocked|done> --next "<one line>" [--summary "<one line>"] [--pr <n>] [--role orchestrator|member] [--checkout <vanished path>]',
        "- bun run beep session open [--json]",
        "- bun run beep session resolve <pr|branch|lane|checkout> [--json]",
        "- bun run beep session presence [--json]",
        "- bun run beep session continuity --input <manifest.json>",
        "- bun run beep session register add|list|convert",
        "- bun run beep session ruling add|list",
        "- bun run beep session handoff [--file <path>] [--gate-snapshot <file>] [--write]",
        "- bun run beep session rehome --from <host/owner/name> --to <host/owner/name> [--apply]",
      ],
      "\n"
    )
  )
).pipe(
  Command.withDescription("Record and read where harness sessions stopped across every clone on this machine"),
  Command.withSubcommands([
    sessionNoteCommand,
    sessionOpenCommand,
    sessionResolveCommand,
    sessionPresenceCommand,
    sessionRegisterCommand,
    sessionRulingCommand,
    sessionHandoffCommand,
    sessionContinuityCommand,
    sessionRehomeCommand,
  ])
);
