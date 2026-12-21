/**
 * Import the existing hosted main feed into the repository history store.
 * Network lookup is explicit; rendering a gate only reads SQLite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import { findRepoRoot } from "@beep/repo-gate-record/PackageLocation";
import { BaselineCoordinates } from "@beep/repo-gate-run/GateHistoryRecord";
import { GateHistoryStore } from "@beep/repo-gate-run/GateHistoryStore";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { CiCommandError } from "../Ci/Ci.errors.ts";
import { MAIN_FEED_ANCESTOR_LIMIT, MainFeed, MainFeedJob, MainFeedRequest, MainFeedResult } from "../Ci/CiMainFeed.ts";
import { HistorySetting, historyStoreLayer, resolveHistoryTarget } from "./GateHistoryRuntime.ts";
import type { FeedReport } from "../Ci/CiFeedArtifact.ts";

/**
 * Persist each decoded hosted report under its selected main head and merge base.
 *
 * **Details**
 *
 * The carrier's run head is authoritative: cached package reports may name an
 * older head or another branch. An index entry disagreeing with its decoded
 * report is refused. Each report commits atomically with its baseline snapshot.
 *
 * **Example** (Import a lookup miss)
 *
 * ```ts
 * import { MainFeedResult } from "@beep/repo-cli/commands/Ci";
 * import { importMainBaseline } from "@beep/repo-cli/commands/Gate";
 * import * as Effect from "effect/Effect";
 *
 * const miss = MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 1 });
 * console.log(Effect.isEffect(importMainBaseline("base", miss))); // true
 * ```
 *
 * @param mergeBase - The lane's merge base used in the feed request.
 * @param result - The existing carrier consumer's decoded result.
 * @returns A concise import receipt, without raw report data.
 * @category use-cases
 * @since 0.0.0
 */
export const importMainBaseline = Effect.fn("Gate.importMainBaseline")(function* (
  mergeBase: string,
  result: MainFeedResult
) {
  return yield* MainFeedResult.match(result, {
    MainFeedMiss: () => Effect.succeed([`no main baseline for ${mergeBase}`]),
    MainFeedHit: Effect.fn("Gate.importMainBaseline.hit")(function* (hit) {
      const store = yield* GateHistoryStore;
      const coordinates = BaselineCoordinates.make({ mergeBase, head: hit.sha, distance: hit.distance });
      const reports = A.flatMap(hit.jobs, (job) => job.reports);
      yield* Effect.forEach(
        reports,
        Effect.fnUntraced(function* ({ entry, record }: FeedReport) {
          if (entry.gate !== record.report.gate || entry.subject !== record.report.subject) {
            return yield* CiCommandError.make({ message: "Hosted feed index disagrees with its gate report." });
          }
          return yield* store.importBaseline(record.report, coordinates);
        }),
        { concurrency: 1, discard: true }
      );
      return [
        `main baseline ${hit.sha}: ${reports.length} report(s), ${hit.distance} commits before merge base; run ${hit.runId} attempt ${hit.runAttempt}; ${hit.requests} REST request(s)`,
        ...A.map(hit.missing, (job) => `no hosted artifact for ${job}`),
      ];
    }),
  });
});

/**
 * Find the nearest hosted report for one gate and subject through the existing feed.
 *
 * **Details**
 *
 * A workflow run without that report is not a baseline. Continue along the
 * bounded first-parent chain when its artifact is missing, expired, empty,
 * or contains only another subject. Distances always refer to the original
 * merge base; every request remains accounted for by MainFeed.
 *
 * **Example** (Look for a package check)
 *
 * ```ts
 * import { MainFeedRequest } from "@beep/repo-cli/commands/Ci";
 * import { lookupSubjectBaseline } from "@beep/repo-cli/commands/Gate";
 * import * as Effect from "effect/Effect";
 *
 * const request = MainFeedRequest.make({ mergeBase: "0000000000000000000000000000000000000001", ancestors: [], jobs: ["lane-check"], gates: ["check"] });
 * console.log(Effect.isEffect(lookupSubjectBaseline(request, "@beep/repo-cli"))); // true
 * ```
 *
 * @param request - The original merge base, bounded ancestors, jobs and gates.
 * @param subject - The exact report subject to import.
 * @returns The nearest matching report set or a miss.
 * @category use-cases
 * @since 0.0.0
 */
export const lookupSubjectBaseline = Effect.fn("Gate.lookupSubjectBaseline")(function* (
  request: MainFeedRequest,
  subject: string
) {
  const feed = yield* MainFeed;
  const ancestors = A.take(request.ancestors, MAIN_FEED_ANCESTOR_LIMIT);
  let cursor = request;
  let offset = 0;
  let spent = 0;
  while (true) {
    const result = yield* feed.lookup(cursor);
    spent += result.requests;
    if (result._tag === "MainFeedMiss")
      return MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: spent });
    const jobs = A.map(result.jobs, (job) =>
      MainFeedJob.make({
        ...job,
        reports: A.filter(
          job.reports,
          ({ entry, record }) => entry.subject === subject && record.report.subject === subject
        ),
      })
    );
    if (A.some(jobs, (job) => A.isReadonlyArrayNonEmpty(job.reports))) {
      return MainFeedResult.cases.MainFeedHit.make({
        ...result,
        jobs,
        distance: offset + result.distance,
        requests: spent,
      });
    }
    const next = offset + result.distance + 1;
    const head = A.get(ancestors, next - 1);
    if (O.isNone(head)) return MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: spent });
    offset = next;
    cursor = MainFeedRequest.make({ ...request, mergeBase: head.value, ancestors: A.drop(ancestors, next) });
  }
});

/**
 * Resolve the checkout merge base, read the existing hosted feed and import it.
 *
 * **Example** (Build an explicit import)
 *
 * ```ts
 * import { baselineLines } from "@beep/repo-cli/commands/Gate";
 * import * as Effect from "effect/Effect";
 *
 * console.log(Effect.isEffect(baselineLines("check", "@beep/repo-cli", ["lane-check"]))); // true
 * ```
 *
 * @param gate - The gate to import.
 * @param subject - The exact package or workspace subject.
 * @param jobs - Exact job and partition suffixes of task-outcomes artifacts.
 * @returns Import receipt lines, or a typed lookup or store failure.
 * @category use-cases
 * @since 0.0.0
 */
export const baselineLines = Effect.fn("Gate.baselineLines")(function* (
  gate: string,
  subject: string,
  jobs: ReadonlyArray<string>
) {
  const path = yield* Path.Path;
  const root = yield* findRepoRoot(path.resolve("."));
  if (O.isNone(root)) return yield* CiCommandError.make({ message: "No repository for the baseline import." });
  const target = yield* resolveHistoryTarget(root.value, HistorySetting.cases.HistoryAuto.make({}));
  if (O.isNone(target)) return ["no history store for this checkout"];
  const git = yield* Git;
  const mergeBase = yield* git.mergeBase(root.value, "HEAD", "origin/main");
  const ancestors = yield* git.revList(root.value, mergeBase, {
    firstParent: true,
    limit: MAIN_FEED_ANCESTOR_LIMIT + 1,
  });
  const request = yield* S.decodeUnknownEffect(MainFeedRequest)({
    mergeBase,
    ancestors: A.drop(ancestors, 1),
    jobs,
    gates: [gate],
  }).pipe(CiCommandError.mapError("Invalid hosted baseline request."));
  const result = yield* lookupSubjectBaseline(request, subject);
  const context = yield* Layer.build(historyStoreLayer(target.value));
  return yield* importMainBaseline(mergeBase, result).pipe(Effect.provideContext(context));
}, Effect.scoped);
