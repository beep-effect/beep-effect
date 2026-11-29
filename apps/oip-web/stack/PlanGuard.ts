/**
 * Pre-deploy check of an `alchemy plan` log for the `OipWeb` stack: refuses a
 * plan that would replace or delete the Vercel project, an environment
 * variable, a domain, a DNS record or the assets bucket.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $OipWebId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { LiveStage } from "./OipWebConfig.ts";

const $I = $OipWebId.create("stack/PlanGuard");

const PlanAction = LiteralKit(["create", "update", "adopted", "replace", "delete", "orphaned", "noop"]).pipe(
  $I.annoteSchema("PlanAction", {
    description: "Per-resource action reported by Alchemy LoggingCli.formatPlanLines (alchemy/src/Cli/LoggingCli.ts).",
  })
);

const DestructiveAction = PlanAction.pick(["replace", "delete", "orphaned"]);

const GuardedKind = LiteralKit(["project", "envVar", "domain", "dns", "bucket"]).pipe(
  $I.annoteSchema("GuardedKind", {
    description: "Resource kind protected from replacement or deletion to prevent oip.law downtime or data loss.",
  })
);

/**
 * Kind of resource a deploy may never replace or delete: `project`, `envVar`, `domain`, `dns` or `bucket`.
 *
 * @category models
 * @since 0.0.0
 */
export type GuardedKind = typeof GuardedKind.Type;

class PlanEntry extends S.Opaque<PlanEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    fqn: S.NonEmptyString,
    action: PlanAction,
  }).pipe(
    $I.annoteSchema("PlanEntry", {
      description: "Resource and action from one alchemy plan line.",
    })
  )
) {}

/**
 * **Example** (Refuse a plan that deletes the project)
 *
 * ```ts
 * import { PlanRefused } from "./PlanGuard.ts"
 *
 * new PlanRefused({ refused: [] })._tag // => "PlanRefused"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PlanRefused extends S.TaggedError<PlanRefused, { readonly brand: unique symbol }>($I`PlanRefused`)(
  "PlanRefused",
  {
    refused: S.Array(PlanEntry).annotateKey({
      description: "The guarded resources the plan would remove.",
    }),
  },
  $I.annoteError<PlanRefused>("PlanRefused", {
    description:
      "The plan replaces, deletes or orphans the guarded OipWeb project, variables, domains, DNS records or assets bucket.",
  })
) {}

/**
 * **Example** (Fail closed on an unreadable plan)
 *
 * ```ts
 * import { PlanUnreadable } from "./PlanGuard.ts"
 *
 * new PlanUnreadable({ reason: "no Plan: summary" }).reason // => "no Plan: summary"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PlanUnreadable extends S.TaggedError<PlanUnreadable, { readonly brand: unique symbol }>(
  $I`PlanUnreadable`
)(
  "PlanUnreadable",
  {
    reason: S.String.annotateKey({
      description: "What could not be read: names FQNs, actions and counts only.",
    }),
  },
  $I.annoteError<PlanUnreadable>("PlanUnreadable", {
    description:
      "The plan cannot be judged with certainty, so it fails closed on a missing summary, unreadable resource line or mismatched counts.",
  })
) {}

const ProdCreatable = LiteralKit([
  "AssetsBucket",
  "EnvNextDisablePwa",
  "EnvHubSpotAccountId",
  "EnvHubSpotServiceKey",
  "Domain-oip-law",
  "Domain-www-oip-law",
  "Domain-opip-law",
  "Domain-www-opip-law",
]).pipe(
  $I.annoteSchema("ProdCreatable", {
    description:
      "Logical ids a first `prod` deploy may plan as `create`. The assets bucket is new; the variables and domains take the create path because their `project` prop is the adopted project's output, unresolved when the plan is made, and reconcile then lands on the live object (a variable is written in place, a domain already on the project is left alone). Everything else exists live and must be adopted, so a planned `create` of it (the project, a DNS record, or any resource added to the stack later) is refused until it is added here deliberately.",
  })
);

const StagingCreatable = LiteralKit([
  "AssetsBucket",
  "EnvNextDisablePwa",
  "EnvHubSpotAccountId",
  "EnvHubSpotServiceKey",
  "Domain-staging-oip-law",
  "Domain-staging-opip-law",
]).pipe(
  $I.annoteSchema("StagingCreatable", {
    description: "OipWeb logical id the staging stage may plan as create.",
  })
);

const creatableOnLiveStage: HashMap.HashMap<string, HashSet.HashSet<string>> = HashMap.make(
  [LiveStage.Enum.prod, HashSet.fromIterable(ProdCreatable.literals)],
  [LiveStage.Enum.staging, HashSet.fromIterable(StagingCreatable.literals)]
);

/**
 * **Example** (Refuse a create outside the allow-list)
 *
 * ```ts
 * import { PlanCreateRefused } from "./PlanGuard.ts"
 *
 * new PlanCreateRefused({ stage: "prod", refused: [] }).stage // => "prod"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PlanCreateRefused extends S.TaggedError<PlanCreateRefused, { readonly brand: unique symbol }>(
  $I`PlanCreateRefused`
)(
  "PlanCreateRefused",
  {
    stage: S.String.annotateKey({
      description: "The live stage the plan is for.",
    }),
    refused: S.Array(PlanEntry).annotateKey({ description: "The creates outside the stage's allow-list." }),
  },
  $I.annoteError<PlanCreateRefused>("PlanCreateRefused", {
    description:
      "Existing live-stage resources must be adopted; creating outside the stage create allow-list is refused.",
  })
) {}

const ansiPattern = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const logPrefixPattern = /^\[\d{2}:\d{2}:\d{2}(?:\.\d+)?\] [A-Z]+(?: \(#\d+\))?: /;

const planSummaryPattern = /^Plan:\s/;

const planLinePattern = /^\[([^\]]+)\] ([a-z]+)\b/;

const resourceLinePattern = /^\[([^\]]+)\] /;

const stageHeaderPattern = /^(?:Plan|Deploy|Destroy) · (\S+)$/;

const summaryCountPattern = /(\d+) to ([a-z]+)/g;

const emptySummaryPattern = /^Plan:\s+no (?:resources|changes)$/;

const countedSummaryPattern = /^Plan:\s+\d+ to [a-z]+(?:, \d+ to [a-z]+)*$/;

const readSummaryCounts = (line: string): O.Option<ReadonlyArray<readonly [string, number]>> => {
  if (emptySummaryPattern.test(line)) return O.some([]);
  if (!countedSummaryPattern.test(line)) return O.none();
  return O.some(
    A.map(
      A.fromIterable(Str.matchAll(summaryCountPattern)(line)),
      (match) => [match[2] ?? "", Number(match[1] ?? "0")] as const
    )
  );
};

const stripAnsi = (line: string): string => Str.replace(ansiPattern, "")(line);

const cleanLine: (line: string) => string = flow(stripAnsi, Str.trim, Str.replace(logPrefixPattern, ""));

const toEntry = (line: string): O.Option<PlanEntry> =>
  pipe(
    O.fromNullishOr(planLinePattern.exec(line)),
    O.flatMap((match) => S.decodeUnknownOption(PlanEntry)({ fqn: match[1], action: match[2] }))
  );

/**
 * The resource lines of a plan log.
 *
 * **Gotchas**
 *
 * Only complete supported summary shapes yield action counts. An explicit empty summary yields no counts; truncated or reshaped summaries such as Plan: 1 to must fail closed.
 *
 * **Example** (Parse a plan)
 *
 * ```ts
 * import { parsePlanLog } from "./PlanGuard.ts"
 *
 * const entries = parsePlanLog("Plan: 1 to update\n[Project] update\n")
 * console.log(entries) // [{ fqn: "Project", action: "update" }]
 * ```
 *
 * @param log - The text `alchemy plan` printed.
 * @returns One entry per resource line, in log order.
 * @category constructors
 * @since 0.0.0
 */
export const parsePlanLog: (log: string) => ReadonlyArray<PlanEntry> = flow(
  Str.split("\n"),
  A.map(flow(cleanLine, toEntry)),
  A.getSomes
);

const logicalIdOf = (fqn: string): string =>
  pipe(
    Str.split("/")(fqn),
    A.last,
    O.getOrElse(() => fqn)
  );

const stageOf = (lines: ReadonlyArray<string>): O.Option<string> =>
  A.findFirst(lines, (line) => O.fromNullishOr(stageHeaderPattern.exec(line)?.[1]));

const disallowedCreates = (stage: string, entries: ReadonlyArray<PlanEntry>): ReadonlyArray<PlanEntry> =>
  O.match(HashMap.get(creatableOnLiveStage, stage), {
    onNone: () => [],
    onSome: (allowed) =>
      A.filter(entries, (entry) => PlanAction.is.create(entry.action) && !HashSet.has(allowed, logicalIdOf(entry.fqn))),
  });

/**
 * The guarded kind of a resource, from the last segment of its FQN.
 *
 * **Example** (Classify a DNS record)
 *
 * ```ts
 * import { guardedKindOf } from "./PlanGuard.ts"
 *
 * console.log(guardedKindOf("Dns-www-oip-law")) // { _tag: "Some", value: "dns" }
 * ```
 *
 * @param fqn - The resource FQN as the plan prints it.
 * @returns The kind, or `None` for a resource outside the guarded set.
 * @category constructors
 * @since 0.0.0
 */
export const guardedKindOf = (fqn: string): O.Option<GuardedKind> => {
  const id = pipe(
    Str.split("/")(fqn),
    A.last,
    O.getOrElse(() => fqn)
  );
  if (id === "Project") return O.some(GuardedKind.Enum.project);
  if (id === "AssetsBucket") return O.some(GuardedKind.Enum.bucket);
  if (Str.startsWith("Domain-")(id)) return O.some(GuardedKind.Enum.domain);
  if (Str.startsWith("Dns-")(id)) return O.some(GuardedKind.Enum.dns);
  if (Str.startsWith("Env")(id)) return O.some(GuardedKind.Enum.envVar);
  return O.none();
};

const countActions = (counts: ReadonlyArray<readonly [string, number]>): HashMap.HashMap<string, number> =>
  A.reduce(counts, HashMap.empty<string, number>(), (acc, [action, count]) =>
    HashMap.set(acc, action, O.getOrElse(HashMap.get(acc, action), () => 0) + count)
  );

/**
 * Check a plan log before a deploy.
 *
 * **Details**
 *
 * Passes a plan whose guarded resources are only created, updated, adopted
 * or unchanged; fails with {@link PlanRefused} when any is replaced, deleted
 * or orphaned. It fails closed with {@link PlanUnreadable} when the log has
 * no `Plan:` summary (a crashed or empty plan), when a resource line
 * (`[<fqn>] ...`) carries an action outside the known set or another shape,
 * and when the per-action counts of the summary differ from the resource
 * lines it lists, so a silently dropped line never passes. The engine's own
 * `RemovalPolicy.protect` refuses the same plans on live stages; this check
 * is the workflow's independent second gate. Failures name resource FQNs and
 * counts only, never line text.
 *
 * **Example** (A passing plan)
 *
 * ```ts
 * import { checkPlan } from "./PlanGuard.ts"
 * import * as Effect from "effect/Effect"
 *
 * const program = checkPlan("Plan: 1 to update\n[Dns-oip-law] update\n")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param log - The text `alchemy plan` printed.
 * @returns The plan's entries when it passes.
 * @category constructors
 * @since 0.0.0
 */
export const checkPlan = Effect.fn("OipWeb.checkPlan")(function* (log: string) {
  const lines = A.map(Str.split("\n")(log), cleanLine);
  const summary = A.findFirst(lines, (line) => planSummaryPattern.test(line));
  if (O.isNone(summary)) {
    return yield* PlanUnreadable.make({ reason: "the log has no Plan: summary line" });
  }
  const stage = stageOf(lines);
  if (O.isNone(stage)) {
    return yield* PlanUnreadable.make({ reason: "the log names no stage (no `Plan · <stage>` line)" });
  }
  const unreadable = A.filterMap(lines, (line) =>
    pipe(
      O.fromNullishOr(resourceLinePattern.exec(line)),
      O.filter(() => O.isNone(toEntry(line))),
      O.map((match) => match[1] ?? ""),
      Result.fromOption(() => line)
    )
  );
  if (A.isReadonlyArrayNonEmpty(unreadable)) {
    return yield* PlanUnreadable.make({ reason: `unreadable resource line for ${A.join(unreadable, ", ")}` });
  }
  const entries = parsePlanLog(log);
  const parsedSummary = readSummaryCounts(summary.value);
  if (O.isNone(parsedSummary)) {
    return yield* PlanUnreadable.make({ reason: "the Plan: summary does not match the supported count grammar" });
  }
  const summaryCounts = parsedSummary.value;
  const unknownSummaryActions = A.filter(summaryCounts, ([action]) => !S.is(PlanAction)(action));
  if (A.isReadonlyArrayNonEmpty(unknownSummaryActions)) {
    return yield* PlanUnreadable.make({
      reason: `the Plan: summary counts an unknown action (${A.join(
        A.map(unknownSummaryActions, ([action]) => action),
        ", "
      )})`,
    });
  }
  const declared = countActions(summaryCounts);
  const listed = countActions(
    A.map(
      A.filter(entries, (entry) => !PlanAction.is.noop(entry.action)),
      (entry) => [entry.action, 1] as const
    )
  );
  const mismatched = A.filter(
    PlanAction.literals,
    (action) =>
      O.getOrElse(HashMap.get(declared, action), () => 0) !== O.getOrElse(HashMap.get(listed, action), () => 0)
  );
  if (A.isReadonlyArrayNonEmpty(mismatched)) {
    return yield* PlanUnreadable.make({
      reason: `the Plan: summary and the resource lines disagree on ${A.join(mismatched, ", ")}`,
    });
  }
  const refused = A.filter(
    entries,
    (entry) => S.is(DestructiveAction)(entry.action) && O.isSome(guardedKindOf(entry.fqn))
  );
  if (A.isReadonlyArrayNonEmpty(refused)) {
    return yield* PlanRefused.make({ refused });
  }
  const creates = disallowedCreates(stage.value, entries);
  if (A.isReadonlyArrayNonEmpty(creates)) {
    return yield* PlanCreateRefused.make({ stage: stage.value, refused: creates });
  }
  return entries;
});
