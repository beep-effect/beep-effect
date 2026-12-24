/**
 * `bun run beep ci fleet-missed-event-check`: the standing, read-only check
 * for `beep-fleet-*` jobs GitHub queued and the new fleet never served.
 *
 * **Details**
 *
 * One run reads the org runners, waits 300 seconds through {@link FleetSleep},
 * reads them again, reads every queued, in-progress and recent run's jobs
 * with full paging, and walks the hook deliveries once (newest first, back to
 * the oldest job that needs them minus two minutes). For each job it reads
 * its window's `queued` delivery details nearest the job's creation first,
 * four at a time, and stops at the first 2xx delivery naming the job; only a
 * job without one reads every candidate. A listing cut at 50 pages short of
 * its total fails the run. A listing that ends short of its total is walked
 * again, up to three walks: a by-status run listing still one run short then
 * counts with a note, and any other short listing fails the run. It
 * prints the step summary, with the number of GitHub requests the reads
 * service counted, and exits non-zero on any alert. It
 * never redelivers, cancels, reruns or writes: the remedies are printed.
 *
 * `--first-read` takes only the first org-runner read and writes it as the
 * `first_read` output. A check that finds that text in `FLEET_FIRST_READ`
 * sleeps only what is left of the 300 seconds and reads the runners once; a
 * missing, unreadable or old read makes it take both reads itself.
 *
 * `--guard` runs the workflow's guard instead: it reads the previous
 * checking run (the newest earlier run of the workflow, from any event, that
 * ran its check job, looking past guard-skipped runs) and writes `run=false`
 * to `$GITHUB_OUTPUT` when that run's check started less than eight minutes
 * ago, `run=true` otherwise. A `workflow_dispatch` always runs, and a read
 * failure fails open.
 *
 * Specification:
 * `goals/infra-alchemy-rebuild/decisions/2026-11-23-standing-missed-event-check.md`.
 *
 * @since 0.0.0
 */

import { ActionOutputs } from "@beep/github-actions/ActionOutputs";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { identity, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { CiCommandError, reportCiCommandError } from "./Ci.errors.ts";
import { CiRunnerOutputsLive } from "./CiRunnerOutputs.ts";
import { layerFleetGithubReadsLive } from "./FleetMissedEvent.live.ts";
import {
  FLEET_RUNNER_READ_GAP,
  FLEET_THRESHOLDS,
  FleetCheckJob,
  FleetDeliveryEvidence,
  FleetFirstRead,
  FleetFirstReadDecision,
  FleetGuardDecision,
  FleetGuardInput,
  FleetHookSource,
  FleetMissedEventInput,
  FleetPreviousRun,
  FleetRunsQuery,
  fleetHookSources,
} from "./FleetMissedEvent.schemas.ts";
import { FleetGithubReads, FleetReadError, FleetSleep, FleetWatchToken } from "./FleetMissedEvent.service.ts";
import {
  checkingRun,
  deliveryCandidates,
  earlierFleetRuns,
  fleetAlerts,
  fleetCheckReport,
  fleetCheckStart,
  fleetFirstReadDecision,
  fleetGuardDecision,
  fleetJobFinding,
  fleetPreviousRun,
  isSuccessfulDelivery,
  judgeDeliveryEvidence,
  needsDeliveryEvidence,
  observeFleetPool,
  productionFleetPools,
  queuedFleetJobs,
  renderFleetCheckSummary,
  renderFleetFirstRead,
  renderFleetFirstReadDecision,
  renderFleetGuardDecision,
} from "./FleetMissedEvent.ts";
import type * as HttpClient from "effect/http/HttpClient";
import type {
  FleetCheckingRun,
  FleetCheckReport,
  FleetDeliveryDetail,
  FleetDeliveryId,
  FleetHookDelivery,
  FleetJob,
  FleetPoolCap,
  FleetQueuedJob,
  FleetRunner,
} from "./FleetMissedEvent.schemas.ts";
import type { FleetGithubReadsShape } from "./FleetMissedEvent.service.ts";

const READ_ATTEMPTS = 3;
const READ_RETRY_SPACING = Duration.seconds(2);
const MAX_LISTING_PAGES = 50;
const MAX_DELIVERY_PAGES = 60;
const JOB_READ_CONCURRENCY = 4;

type Sleep = (duration: Duration.Duration) => Effect.Effect<void>;

const retried =
  (sleep: Sleep) =>
  <A>(read: () => Effect.Effect<A, FleetReadError>): Effect.Effect<A, FleetReadError> => {
    const attempt = (n: number): Effect.Effect<A, FleetReadError> =>
      read().pipe(
        Effect.catchTag("FleetReadError", (error) =>
          n >= READ_ATTEMPTS ? Effect.fail(error) : Effect.andThen(sleep(READ_RETRY_SPACING), attempt(n + 1))
        )
      );
    return attempt(1);
  };

const MAX_LISTING_WALKS = 3;
// decision: fleet-by-status-listing-one-short
const BY_STATUS_MISSING_ITEMS_ALLOWED = 1;
const NO_MISSING_ITEMS_ALLOWED = 0;

interface ListingPage<A> {
  readonly items: ReadonlyArray<A>;
  readonly totalCount: number;
}

interface ListingShortfall {
  readonly page: number;
  readonly read: number;
  readonly total: number;
}

interface ListingWalk<A> {
  readonly consistent: boolean;
  readonly items: ReadonlyArray<A>;
  readonly keys: HashSet.HashSet<number>;
  readonly pages: number;
  readonly shortfall: O.Option<ListingShortfall>;
}

interface Listing<A> {
  readonly endpoint: string;
  readonly keyOf: (item: A) => number;
  readonly missingItemsAllowed: number;
  readonly readPage: (page: number) => Effect.Effect<ListingPage<A>, FleetReadError>;
}

const walkListing = <A>({ endpoint, readPage, keyOf }: Listing<A>): Effect.Effect<ListingWalk<A>, FleetReadError> => {
  const finish = (
    items: ReadonlyArray<A>,
    pages: number,
    totalsAgree: boolean,
    unmetTotal: O.Option<number>
  ): ListingWalk<A> => {
    const keys = HashSet.fromIterable(A.map(items, keyOf));
    return {
      items,
      keys,
      pages,
      shortfall: O.map(unmetTotal, (total) => ({ page: pages, read: HashSet.size(keys), total })),
      consistent: totalsAgree && O.isNone(unmetTotal) && HashSet.size(keys) === A.length(items),
    };
  };
  const go = (
    page: number,
    collected: ReadonlyArray<A>,
    firstTotal: O.Option<number>
  ): Effect.Effect<ListingWalk<A>, FleetReadError> =>
    Effect.flatMap(readPage(page), ({ items, totalCount }) => {
      const all = A.appendAll(collected, items);
      const total = O.getOrElse(firstTotal, () => totalCount);
      const totalsAgree = total === totalCount;
      return A.isReadonlyArrayEmpty(items) && A.length(all) < totalCount
        ? Effect.succeed(finish(all, page, totalsAgree, O.some(totalCount)))
        : !totalsAgree || A.length(all) >= totalCount
          ? Effect.succeed(finish(all, page, totalsAgree, O.none()))
          : page < MAX_LISTING_PAGES
            ? go(page + 1, all, O.some(total))
            : Effect.fail(
                FleetReadError.make({ endpoint, message: `listing truncated at ${MAX_LISTING_PAGES} pages` })
              );
    });
  return go(1, A.empty(), O.none());
};

const walksAgree = <A>(previous: O.Option<ListingWalk<A>>, walk: ListingWalk<A>): boolean =>
  O.exists(
    previous,
    (earlier) =>
      earlier.consistent &&
      HashSet.size(earlier.keys) === HashSet.size(walk.keys) &&
      HashSet.isSubset(earlier.keys, walk.keys)
  );

interface SettledListing<A> {
  readonly items: ReadonlyArray<A>;
  readonly note: O.Option<string>;
}

const unionOfWalks = <A>(walks: ReadonlyArray<ListingWalk<A>>, keyOf: (item: A) => number): ReadonlyArray<A> => {
  const items = A.flatMap(walks, (walk) => walk.items);
  const latest = A.reduce(items, HashMap.empty<number, A>(), (acc, item) => HashMap.set(acc, keyOf(item), item));
  return A.getSomes(A.map(A.dedupe(A.map(items, keyOf)), (key) => HashMap.get(latest, key)));
};

const missingItems = (shortfall: ListingShortfall): number => shortfall.total - shortfall.read;

const leastShortfall = <A>(walks: ReadonlyArray<ListingWalk<A>>): O.Option<ListingShortfall> =>
  O.flatMap(O.all(A.map(walks, (walk) => walk.shortfall)), (shortfalls) =>
    A.head(A.sort(shortfalls, Order.mapInput(Order.Number, missingItems)))
  );

const settleUnconfirmed = <A>(
  listing: Listing<A>,
  walks: ReadonlyArray<ListingWalk<A>>
): Effect.Effect<SettledListing<A>, FleetReadError> => {
  const settled = (detail: string): SettledListing<A> => ({
    items: unionOfWalks(walks, listing.keyOf),
    note: O.some(`${listing.endpoint}: listing unstable (${A.length(walks)} walks${detail})`),
  });
  return O.match(leastShortfall(walks), {
    onNone: () => Effect.succeed(settled("")),
    onSome: (shortfall) =>
      missingItems(shortfall) <= listing.missingItemsAllowed
        ? Effect.succeed(settled(`, at best ${shortfall.read} of ${shortfall.total} items`))
        : Effect.fail(
            FleetReadError.make({
              endpoint: listing.endpoint,
              message: `listing stopped at page ${shortfall.page} with ${shortfall.read} of ${shortfall.total} items`,
            })
          ),
  });
};

const allPages = <A>(sleep: Sleep, listing: Listing<A>): Effect.Effect<SettledListing<A>, FleetReadError> => {
  const settle = (walks: ReadonlyArray<ListingWalk<A>>): Effect.Effect<SettledListing<A>, FleetReadError> =>
    Effect.flatMap(walkListing(listing), (walk) => {
      const walked = A.append(walks, walk);
      const confirmed = A.isReadonlyArrayEmpty(walks) ? walk.pages === 1 : walksAgree(A.last(walks), walk);
      return walk.consistent && confirmed
        ? Effect.succeed({ items: walk.items, note: O.none() })
        : A.length(walked) >= MAX_LISTING_WALKS
          ? settleUnconfirmed(listing, walked)
          : O.isSome(walk.shortfall)
            ? Effect.andThen(sleep(READ_RETRY_SPACING), settle(walked))
            : settle(walked);
    });
  return settle(A.empty());
};

const noted =
  (notes: Ref.Ref<ReadonlyArray<string>>) =>
  <A>(listing: SettledListing<A>): Effect.Effect<ReadonlyArray<A>> =>
    Effect.as(
      Ref.update(notes, (all) => A.appendAll(all, O.toArray(listing.note))),
      listing.items
    );

const asCommandError = (error: FleetReadError): CiCommandError =>
  CiCommandError.make({ message: `GitHub read ${error.endpoint} failed: ${error.message}` });

interface FleetReadContext {
  readonly notes: Ref.Ref<ReadonlyArray<string>>;
  readonly reads: FleetGithubReadsShape;
  readonly retry: <A>(read: () => Effect.Effect<A, FleetReadError>) => Effect.Effect<A, FleetReadError>;
  readonly sleep: Sleep;
}

const readRunners = (context: FleetReadContext): Effect.Effect<ReadonlyArray<FleetRunner>, FleetReadError> =>
  allPages(context.sleep, {
    endpoint: "org runners",
    missingItemsAllowed: NO_MISSING_ITEMS_ALLOWED,
    readPage: (page) =>
      Effect.map(
        context.retry(() => context.reads.runnersPage(page)),
        (read) => ({
          items: read.runners,
          totalCount: read.totalCount,
        })
      ),
    keyOf: (runner) => runner.id,
  }).pipe(Effect.flatMap(noted(context.notes)));

const readRunIds = (context: FleetReadContext, query: FleetRunsQuery) =>
  allPages(context.sleep, {
    endpoint: `runs ${query._tag}`,
    missingItemsAllowed: FleetRunsQuery.guards.ByStatus(query)
      ? BY_STATUS_MISSING_ITEMS_ALLOWED
      : NO_MISSING_ITEMS_ALLOWED,
    readPage: (page) =>
      Effect.map(
        context.retry(() => context.reads.runsPage(query, page)),
        (read) => ({
          items: read.runIds,
          totalCount: read.totalCount,
        })
      ),
    keyOf: identity,
  }).pipe(Effect.flatMap(noted(context.notes)));

const readRunJobs = (context: FleetReadContext, runId: number) =>
  allPages(context.sleep, {
    endpoint: `runs/${runId}/jobs`,
    missingItemsAllowed: NO_MISSING_ITEMS_ALLOWED,
    readPage: (page) =>
      Effect.map(
        context.retry(() => context.reads.jobsPage(runId, page)),
        (read) => ({
          items: read.jobs,
          totalCount: read.totalCount,
        })
      ),
    keyOf: (job) => job.id,
  }).pipe(Effect.flatMap(noted(context.notes)));

const readPoolJobs = Effect.fnUntraced(function* (
  context: FleetReadContext,
  labels: HashSet.HashSet<string>,
  queryAt: number
) {
  const queries = [
    FleetRunsQuery.cases.ByStatus.make({ status: "queued" }),
    FleetRunsQuery.cases.ByStatus.make({ status: "in_progress" }),
    FleetRunsQuery.cases.CreatedSince.make({ since: queryAt - FLEET_THRESHOLDS.lookback }),
  ];
  const runIds = yield* Effect.forEach(queries, (query) => readRunIds(context, query), { concurrency: 1 });
  const unique = A.fromIterable(HashSet.fromIterable(A.flatten(runIds)));
  const jobs = yield* Effect.forEach(unique, (runId) => readRunJobs(context, runId), {
    concurrency: JOB_READ_CONCURRENCY,
  });
  return {
    jobs: A.filter(A.flatten(jobs), (job: FleetJob) => A.some(job.labels, (label) => HashSet.has(labels, label))),
    lookbackRunIds: HashSet.fromIterable(O.getOrElse(A.last(runIds), A.empty<number>)),
  };
});

interface DeliveryWalk {
  readonly deliveries: ReadonlyArray<FleetHookDelivery>;
  readonly failure: O.Option<string>;
  readonly listingEnded: boolean;
  readonly oldestReached: O.Option<number>;
}

const walkDeliveries = (context: FleetReadContext, hookId: FleetDeliveryId, stopAt: number) => {
  const go = (cursor: O.Option<string>, pages: number, walk: DeliveryWalk): Effect.Effect<DeliveryWalk> =>
    context
      .retry(() => context.reads.deliveriesPage(hookId, cursor))
      .pipe(
        Effect.matchEffect({
          onFailure: (error) =>
            Effect.succeed({
              ...walk,
              failure: O.some(`a delivery page read failed after ${READ_ATTEMPTS} attempts (${error.message})`),
            }),
          onSuccess: (page) => {
            const oldestReached = O.orElse(
              O.map(A.last(page.deliveries), (delivery) => delivery.deliveredAt),
              () => walk.oldestReached
            );
            const next = { ...walk, deliveries: A.appendAll(walk.deliveries, page.deliveries), oldestReached };
            const reached =
              A.isReadonlyArrayEmpty(page.deliveries) || O.exists(oldestReached, (oldest) => oldest < stopAt);
            const capped: DeliveryWalk = {
              ...next,
              failure: O.some(`the delivery walk stopped at ${MAX_DELIVERY_PAGES} pages`),
            };
            return O.match(page.nextCursor, {
              onNone: () => Effect.succeed({ ...next, listingEnded: true }),
              onSome: (nextCursor) =>
                reached
                  ? Effect.succeed(next)
                  : pages + 1 >= MAX_DELIVERY_PAGES
                    ? Effect.succeed(capped)
                    : go(O.some(nextCursor), pages + 1, next),
            });
          },
        })
      );
  return go(O.none(), 0, { deliveries: A.empty(), oldestReached: O.none(), failure: O.none(), listingEnded: false });
};

type DetailReads = HashMap.HashMap<string, O.Option<FleetDeliveryDetail>>;

const nearestCreationFirst = (job: FleetJob): Order.Order<FleetHookDelivery> =>
  Order.mapInput(Order.Number, (delivery: FleetHookDelivery) => Math.abs(delivery.deliveredAt - job.createdAt));

const deliversJob = (job: FleetJob, details: DetailReads) => (delivery: FleetHookDelivery) =>
  isSuccessfulDelivery(delivery) &&
  O.exists(O.flatten(HashMap.get(details, delivery.id)), (detail) => O.contains(detail.workflowJobId, `${job.id}`));

const searchJobDetails = (
  context: FleetReadContext,
  hookId: FleetDeliveryId,
  job: FleetJob,
  candidates: ReadonlyArray<FleetHookDelivery>,
  details: DetailReads
): Effect.Effect<DetailReads> => {
  const unread = A.filter(candidates, (delivery) => !HashMap.has(details, delivery.id));
  return A.some(candidates, deliversJob(job, details)) || A.isReadonlyArrayEmpty(unread)
    ? Effect.succeed(details)
    : Effect.forEach(
        A.take(unread, JOB_READ_CONCURRENCY),
        (delivery) =>
          context
            .retry(() => context.reads.deliveryDetail(hookId, delivery.id))
            .pipe(
              Effect.option,
              Effect.map((detail): readonly [string, O.Option<FleetDeliveryDetail>] => [delivery.id, detail])
            ),
        { concurrency: JOB_READ_CONCURRENCY }
      ).pipe(
        Effect.flatMap((reads) =>
          searchJobDetails(
            context,
            hookId,
            job,
            candidates,
            A.reduce(reads, details, (acc, [id, detail]) => HashMap.set(acc, id, detail))
          )
        )
      );
};

const readDetails = (
  context: FleetReadContext,
  hookId: FleetDeliveryId,
  jobs: ReadonlyArray<FleetJob>,
  deliveries: ReadonlyArray<FleetHookDelivery>
): Effect.Effect<DetailReads> =>
  Effect.reduce(jobs, HashMap.empty<string, O.Option<FleetDeliveryDetail>>, (details, job) =>
    searchJobDetails(
      context,
      hookId,
      job,
      A.sort(deliveryCandidates(job, deliveries), nearestCreationFirst(job)),
      details
    )
  );

const hookEvidence = Effect.fnUntraced(function* (
  context: FleetReadContext,
  hookId: FleetDeliveryId,
  jobs: ReadonlyArray<FleetJob>
) {
  const stopAt =
    A.reduce(jobs, Number.POSITIVE_INFINITY, (oldest, job) => Math.min(oldest, job.createdAt)) -
    FLEET_THRESHOLDS.deliveryLead;
  const walk = yield* walkDeliveries(context, hookId, stopAt);
  const details = yield* readDetails(context, hookId, jobs, walk.deliveries);
  return A.map(jobs, (job): readonly [number, FleetDeliveryEvidence] => [
    job.id,
    judgeDeliveryEvidence({
      job,
      hookId,
      deliveries: walk.deliveries,
      oldestReached: walk.oldestReached,
      walkFailure: walk.failure,
      listingEnded: walk.listingEnded,
      details,
    }),
  ]);
});

const collectEvidence = Effect.fnUntraced(function* (
  context: FleetReadContext,
  queued: ReadonlyArray<FleetQueuedJob>,
  now: number
) {
  const byHook = A.reduce(queued, HashMap.empty<string, ReadonlyArray<FleetJob>>(), (acc, entry) =>
    FleetHookSource.guards.RepositoryHook(entry.source) && needsDeliveryEvidence(entry, now)
      ? HashMap.set(
          acc,
          entry.source.hookId,
          A.append(O.getOrElse(HashMap.get(acc, entry.source.hookId), A.empty<FleetJob>), entry.job)
        )
      : acc
  );
  const read = yield* Effect.forEach(A.fromIterable(byHook), ([hookId, jobs]) => hookEvidence(context, hookId, jobs), {
    concurrency: 1,
  });
  const gate = A.map(
    A.filter(queued, (entry) => FleetHookSource.guards.NoHook(entry.source)),
    (entry): readonly [number, FleetDeliveryEvidence] => [entry.job.id, FleetDeliveryEvidence.cases.Gate.make({})]
  );
  return HashMap.fromIterable(A.appendAll(A.flatten(read), gate));
});

interface FleetRunReads {
  readonly reads: FleetGithubReadsShape;
  readonly retry: <A>(read: () => Effect.Effect<A, FleetReadError>) => Effect.Effect<A, FleetReadError>;
}

const previousCheckingRun = (
  context: FleetRunReads,
  workflowFile: string,
  currentRunId: O.Option<number>
): Effect.Effect<O.Option<FleetCheckingRun>, FleetReadError> =>
  context
    .retry(() => context.reads.workflowRuns(workflowFile))
    .pipe(
      Effect.flatMap((runs) =>
        Effect.findFirstFilter(earlierFleetRuns(runs, currentRunId), (run) =>
          context
            .retry(() => context.reads.checkJob(run.id))
            .pipe(Effect.map((job) => Result.fromOption(checkingRun(run, job), () => run)))
        )
      )
    );

const currentCheckStart = (
  context: FleetRunReads,
  currentRunId: O.Option<number>,
  previous: O.Option<FleetCheckingRun>,
  reusedFirstRead: boolean
): Effect.Effect<O.Option<number>> =>
  O.isNone(previous)
    ? Effect.succeedNone
    : O.match(currentRunId, {
        onNone: () => Effect.succeedNone,
        onSome: (runId) =>
          context
            .retry(() => context.reads.checkJob(runId))
            .pipe(
              Effect.map(
                FleetCheckJob.match({
                  Ran: (ran) => O.some(fleetCheckStart({ ...ran, reusedFirstRead })),
                  NotRan: () => O.none<number>(),
                })
              ),
              Effect.orElseSucceed(O.none<number>)
            ),
      });

const makeReadContext = Effect.gen(function* () {
  const reads = yield* FleetGithubReads;
  const { sleep } = yield* FleetSleep;
  const notes = yield* Ref.make<ReadonlyArray<string>>(A.empty());
  const context: FleetReadContext = { notes, reads, retry: retried(sleep), sleep };
  return context;
});

const takeFirstRead = Effect.fnUntraced(function* (context: FleetReadContext) {
  const startedAt = yield* Clock.currentTimeMillis;
  const runners = yield* readRunners(context).pipe(Effect.mapError(asCommandError));
  return FleetFirstRead.make({
    startedAt,
    endedAt: yield* Clock.currentTimeMillis,
    runners,
    listingNotes: yield* Ref.get(context.notes),
    githubRequests: yield* context.reads.requestCount,
  });
});

interface SettledFirstRead {
  readonly gapLeft: number;
  readonly read: FleetFirstRead;
  readonly requestsBefore: number;
  readonly reused: boolean;
}

// decision: fleet-gap-waits-without-a-runner
const settleFirstRead = Effect.fnUntraced(function* (context: FleetReadContext, saved: O.Option<string>) {
  const readHere = Effect.map(
    takeFirstRead(context),
    (read): SettledFirstRead => ({
      read,
      gapLeft: Duration.toMillis(FLEET_RUNNER_READ_GAP),
      requestsBefore: 0,
      reused: false,
    })
  );
  if (O.isNone(saved)) {
    return yield* readHere;
  }
  const decision = fleetFirstReadDecision({ now: yield* Clock.currentTimeMillis, saved: saved.value });
  yield* Console.log(renderFleetFirstReadDecision(decision));
  if (FleetFirstReadDecision.guards.ReadBoth(decision)) {
    return yield* readHere;
  }
  const { gapLeft, read } = decision;
  yield* Ref.update(context.notes, (notes) => A.appendAll(read.listingNotes, notes));
  const reused: SettledFirstRead = { read, gapLeft, requestsBefore: read.githubRequests, reused: true };
  return reused;
});

/**
 * Take the first org-runner read on its own, print one line about it, and
 * write it as the `first_read` step output when asked, for the check job of
 * the same workflow run.
 *
 * **Details**
 *
 * The read keeps only the runners of the given pools: the check judges no
 * other runner, and a step's environment is printed in a public log.
 *
 * **Example** (Build a first read)
 *
 * ```ts import.meta.vitest name="Build a first read"
 * import { productionFleetPools, runFleetFirstRead } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * const read = runFleetFirstRead({ pools: productionFleetPools, githubOutput: false })
 * Effect.isEffect(read) // => true
 * ```
 *
 * @param input - The pools to keep, and whether to write the read to `$GITHUB_OUTPUT`.
 * @returns The runners of those pools, with when the read started and ended.
 * @category use-cases
 * @since 0.0.0
 */
export const runFleetFirstRead = Effect.fn("Ci.runFleetFirstRead")(function* (input: {
  readonly githubOutput: boolean;
  readonly pools: ReadonlyArray<FleetPoolCap>;
}): Effect.fn.Return<FleetFirstRead, CiCommandError, FleetGithubReads | FleetSleep | ActionOutputs> {
  const orgRead = yield* Effect.flatMap(makeReadContext, takeFirstRead);
  const read = FleetFirstRead.make({
    ...orgRead,
    runners: A.filter(orgRead.runners, (runner) =>
      A.some(input.pools, (pool) => A.contains(runner.labels, pool.label))
    ),
  });
  yield* Console.log(renderFleetFirstRead(read));
  if (input.githubOutput) {
    const outputs = yield* ActionOutputs;
    yield* outputs
      .setJson("first_read", read, FleetFirstRead)
      .pipe(CiCommandError.mapError("Failed to append the first runner read to $GITHUB_OUTPUT."));
  }
  return read;
});

/**
 * Run the check once: read, judge, print the summary, and append it to
 * `$GITHUB_STEP_SUMMARY` when that is set.
 *
 * **Details**
 *
 * A check that reuses the saved first read writes `first_read_reused=true` to
 * `$GITHUB_OUTPUT` when asked, before it waits, so its job can record the
 * reuse for later runs even when the check then fails.
 *
 * **Example** (Build a run)
 *
 * ```ts
 * import { FleetMissedEventInput, fleetHookSources, productionFleetPools, runFleetMissedEventCheck } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const input = FleetMissedEventInput.make({
 *   repository: "beep-effect/beep-effect",
 *   workflowFile: "fleet-missed-event-check.yml",
 *   currentRunId: O.none(),
 *   stepSummary: false,
 *   pools: productionFleetPools,
 *   hookSources: fleetHookSources,
 * })
 * console.log(Effect.isEffect(runFleetMissedEventCheck(input))) // true
 * ```
 *
 * @param input - The resolved inputs.
 * @returns The run's report.
 * @category use-cases
 * @since 0.0.0
 */
export const runFleetMissedEventCheck = Effect.fn("Ci.runFleetMissedEventCheck")(function* (
  input: FleetMissedEventInput
): Effect.fn.Return<FleetCheckReport, CiCommandError, FleetGithubReads | FleetSleep | ActionOutputs> {
  const context = yield* makeReadContext;
  const first = yield* settleFirstRead(context, input.savedFirstRead);
  if (first.reused && input.githubOutput) {
    const outputs = yield* ActionOutputs;
    yield* outputs
      .set("first_read_reused", "true")
      .pipe(CiCommandError.mapError("Failed to append the reused first read to $GITHUB_OUTPUT."));
  }
  yield* context.sleep(Duration.millis(first.gapLeft));
  const secondRead = yield* readRunners(context).pipe(Effect.mapError(asCommandError));
  const queryAt = yield* Clock.currentTimeMillis;
  const labels = HashSet.fromIterable(A.map(input.pools, (pool) => pool.label));
  const { jobs, lookbackRunIds } = yield* readPoolJobs(context, labels, queryAt).pipe(Effect.mapError(asCommandError));
  const now = yield* Clock.currentTimeMillis;
  const observations = A.map(input.pools, (pool) =>
    observeFleetPool({
      pool,
      firstReadAt: first.read.startedAt,
      firstRead: first.read.runners,
      secondRead,
      jobs,
      now,
    })
  );
  const queued = queuedFleetJobs({ observations, jobs, lookbackRunIds, hookSources: input.hookSources, now });
  const evidence = yield* collectEvidence(context, queued, now);
  const previousRun = yield* previousCheckingRun(context, input.workflowFile, input.currentRunId).pipe(
    Effect.flatMap((previous) =>
      Effect.map(currentCheckStart(context, input.currentRunId, previous, first.reused), (currentStartedAt) =>
        fleetPreviousRun({ previous, currentStartedAt, jobs, checkedAt: now })
      )
    ),
    Effect.catchTag("FleetReadError", (error) =>
      Effect.succeed(FleetPreviousRun.cases.Unreadable.make({ reason: error.message }))
    )
  );
  const report = fleetCheckReport({
    repository: input.repository,
    checkedAt: now,
    pools: observations,
    findings: A.map(queued, (entry) => fleetJobFinding(entry, HashMap.get(evidence, entry.job.id))),
    previousRun,
    githubRequests: first.requestsBefore + (yield* context.reads.requestCount),
    listingNotes: yield* Ref.get(context.notes),
  });
  const summary = renderFleetCheckSummary(report);
  yield* Console.log(summary);
  if (input.stepSummary) {
    const outputs = yield* ActionOutputs;
    yield* outputs
      .summary(summary)
      .pipe(CiCommandError.mapError("Failed to append the missed-event check to $GITHUB_STEP_SUMMARY."));
  }
  return report;
});

/**
 * Run the workflow's guard once: decide whether this run checks, print the
 * decision, and write `run=true` or `run=false` to `$GITHUB_OUTPUT` when
 * asked.
 *
 * **Details**
 *
 * A `workflow_dispatch` reads nothing and runs. Otherwise the guard reads the
 * previous checking run the check itself names, and any read failure, the
 * token included, fails open to `run=true`.
 *
 * **Example** (Build a guard run)
 *
 * ```ts
 * import { FleetGuardInput, runFleetMissedEventGuard } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const input = FleetGuardInput.make({
 *   repository: "beep-effect/beep-effect",
 *   workflowFile: "fleet-missed-event-check.yml",
 *   currentRunId: O.none(),
 *   event: "workflow_run",
 *   githubOutput: false,
 * })
 * console.log(Effect.isEffect(runFleetMissedEventGuard(input))) // true
 * ```
 *
 * @param input - The resolved guard inputs.
 * @returns The guard's decision.
 * @category use-cases
 * @since 0.0.0
 */
export const runFleetMissedEventGuard = Effect.fn("Ci.runFleetMissedEventGuard")(function* (
  input: FleetGuardInput
): Effect.fn.Return<FleetGuardDecision, CiCommandError, FleetGithubReads | FleetSleep | ActionOutputs> {
  const reads = yield* FleetGithubReads;
  const { sleep } = yield* FleetSleep;
  const context: FleetRunReads = { reads, retry: retried(sleep) };
  const previous =
    input.event === "workflow_dispatch"
      ? Result.succeed(O.none<FleetCheckingRun>())
      : yield* previousCheckingRun(context, input.workflowFile, input.currentRunId).pipe(
          Effect.result,
          Effect.map(Result.mapError((error) => `${error.endpoint}: ${error.message}`))
        );
  const now = yield* Clock.currentTimeMillis;
  const decision = fleetGuardDecision({ event: input.event, now, previous });
  yield* Console.log(renderFleetGuardDecision(decision, now));
  if (input.githubOutput) {
    const outputs = yield* ActionOutputs;
    yield* outputs
      .set("run", FleetGuardDecision.guards.Skip(decision) ? "false" : "true")
      .pipe(CiCommandError.mapError("Failed to append the guard decision to $GITHUB_OUTPUT."));
  }
  return decision;
});

/**
 * Fail when a report holds any alert, so the run exits non-zero.
 *
 * **Example** (A green report passes)
 *
 * ```ts
 * import { FleetCheckReport, FleetPreviousRun, failOnFleetAlerts } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * const report = FleetCheckReport.make({
 *   repository: "beep-effect/beep-effect",
 *   checkedAt: 0,
 *   pools: [],
 *   findings: [],
 *   previousRun: FleetPreviousRun.cases.NoneFound.make({}),
 * })
 * console.log(Effect.isEffect(failOnFleetAlerts(report))) // true
 * ```
 *
 * @param report - The run's report.
 * @returns Success when no finding alerts.
 * @category use-cases
 * @since 0.0.0
 */
export const failOnFleetAlerts = (report: FleetCheckReport): Effect.Effect<void, CiCommandError> =>
  A.match(fleetAlerts(report), {
    onEmpty: () => Effect.void,
    onNonEmpty: (alerts) =>
      Effect.fail(
        CiCommandError.make({ message: `fleet missed-event check: ${A.length(alerts)} alert(s); see the step summary` })
      ),
  });

const optionalEnv = (name: string) =>
  Config.option(Config.String(name)).pipe(Effect.orElseSucceed(O.none<string>), Effect.map(O.filter(Str.isNonEmpty)));

const resolveInput = Effect.fn("Ci.resolveFleetMissedEventInput")(function* (flags: {
  readonly repository: O.Option<string>;
  readonly workflowFile: string;
}) {
  const repository = yield* pipe(
    flags.repository,
    O.match({ onNone: () => optionalEnv("GH_REPO"), onSome: Effect.succeedSome }),
    Effect.flatMap(
      O.match({
        onNone: () => Effect.fail(CiCommandError.make({ message: "Pass --repository or set GH_REPO." })),
        onSome: Effect.succeed,
      })
    )
  );
  const runIdText = yield* optionalEnv("GITHUB_RUN_ID");
  const currentRunId = O.flatMap(runIdText, (value) => {
    const id = Number(value);
    return Number.isSafeInteger(id) ? O.some(id) : O.none();
  });
  const summaryPath = yield* optionalEnv("GITHUB_STEP_SUMMARY");
  const stepSummary = O.isSome(summaryPath);
  const savedFirstRead = yield* optionalEnv("FLEET_FIRST_READ");
  const outputPath = yield* optionalEnv("GITHUB_OUTPUT");
  return FleetMissedEventInput.make({
    repository,
    workflowFile: flags.workflowFile,
    currentRunId,
    stepSummary,
    pools: productionFleetPools,
    hookSources: fleetHookSources,
    savedFirstRead,
    githubOutput: O.isSome(outputPath),
  });
});

const resolveGuardInput = Effect.fn("Ci.resolveFleetGuardInput")(function* (input: FleetMissedEventInput) {
  const event = yield* optionalEnv("GITHUB_EVENT_NAME");
  return FleetGuardInput.make({
    repository: input.repository,
    workflowFile: input.workflowFile,
    currentRunId: input.currentRunId,
    event: O.getOrElse(event, () => "local"),
    githubOutput: input.githubOutput,
  });
});

/**
 * The live services of one run: the GitHub reads over the minted token in
 * `GH_TOKEN`, and the real sleep.
 *
 * **Example** (Build the live layer)
 *
 * ```ts
 * import { layerFleetMissedEventLive } from "@beep/repo-cli/commands/Ci"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(layerFleetMissedEventLive("beep-effect/beep-effect"))) // true
 * ```
 *
 * @param repository - The `owner/name` repository.
 * @returns A layer of the reads and the sleep seam.
 * @category layers
 * @since 0.0.0
 */
export const layerFleetMissedEventLive = (
  repository: string
): Layer.Layer<FleetGithubReads | FleetSleep, never, HttpClient.HttpClient> =>
  Layer.mergeAll(
    layerFleetGithubReadsLive(repository).pipe(Layer.provide(FleetWatchToken.layerEnv)),
    FleetSleep.layerLive
  );

/**
 * The `ci fleet-missed-event-check` subcommand.
 *
 * **Example** (Register the subcommand)
 *
 * ```ts
 * import { ciFleetMissedEventCheckCommand } from "@beep/repo-cli/commands/Ci"
 * import * as Command from "effect/cli/Command"
 *
 * const ci = Command.make("ci").pipe(Command.withSubcommands([ciFleetMissedEventCheckCommand]))
 * console.log(typeof ci) // "object"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciFleetMissedEventCheckCommand = Command.make(
  "fleet-missed-event-check",
  {
    repository: Flag.String("repository").pipe(
      Flag.optional,
      Flag.withDescription("The owner/name repository to check (default: GH_REPO)")
    ),
    workflowFile: Flag.String("workflow-file").pipe(
      Flag.withDefault("fleet-missed-event-check.yml"),
      Flag.withDescription("The check's own workflow file, whose previous check run the summary names")
    ),
    guard: Flag.Boolean("guard").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Run the workflow's guard: write run=false to GITHUB_OUTPUT when a check started less than 8 minutes ago"
      )
    ),
    firstRead: Flag.Boolean("first-read").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Take only the first org-runner read and write it to GITHUB_OUTPUT as first_read, for the check's FLEET_FIRST_READ"
      )
    ),
  },
  (flags) =>
    pipe(
      resolveInput(flags),
      Effect.flatMap((input) =>
        Effect.flatMap(Layer.build(layerFleetMissedEventLive(input.repository)), (context) =>
          flags.guard
            ? Effect.provideContext(Effect.flatMap(resolveGuardInput(input), runFleetMissedEventGuard), context).pipe(
                Effect.asVoid
              )
            : flags.firstRead
              ? Effect.provideContext(runFleetFirstRead(input), context).pipe(Effect.asVoid)
              : Effect.provideContext(Effect.flatMap(runFleetMissedEventCheck(input), failOnFleetAlerts), context)
        ).pipe(Effect.scoped)
      ),
      Effect.catchTag("CiCommandError", reportCiCommandError)
    )
).pipe(
  Command.withDescription("Read-only check for fleet jobs GitHub queued and no runner served; fails on any alert"),
  Command.provide(CiRunnerOutputsLive)
);
