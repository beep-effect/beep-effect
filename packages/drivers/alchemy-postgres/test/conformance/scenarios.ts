/**
 * Platform conformance suite (goals/alchemy-vault-sync-slice, PR 2a): the same
 * aggregate and policy scenarios run against `Domain.InMemory` (the reference)
 * and the Postgres driver, so the driver is held to the upstream semantics.
 *
 * Scenarios run with the live clock: the platforms fire scheduled commands and
 * drain deliveries on their own clocks, in background fibers the tests do not own.
 */

import * as Domain from "@alchemy.run/domain";
import { Internals } from "@alchemy.run/domain/Model";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import type * as DomainPlatform from "@alchemy.run/domain/Platform";

const AccountId = S.String.pipe(S.brand("ConformanceAccountId"));
const Actor = S.Struct({ principal: S.String, sourceKind: S.Literals(["user", "system"]) });

class CurrentActor extends Domain.RequestContext<CurrentActor>()("Conformance/CurrentActor", Actor) {}

class NotOpen extends S.TaggedError<NotOpen, { readonly brand: unique symbol }>()("NotOpen", {}) {}
class AccountOpened extends Domain.Event("AccountOpened", { owner: S.String }) {}
class MoneyDeposited extends Domain.Event("MoneyDeposited", { amount: S.Int }) {
  static readonly schemaVersion = 2;
}
class Reminded extends Domain.Event("Reminded", {}) {}

class OpenAccount extends Domain.Command("OpenAccount", {
  input: { accountId: AccountId, owner: S.String },
  events: [AccountOpened],
}) {}
class Deposit extends Domain.Command("Deposit", {
  input: { accountId: AccountId, amount: S.Int },
  events: [MoneyDeposited],
  rejects: [NotOpen],
}) {}
class Remind extends Domain.Command("Remind", { input: { accountId: AccountId }, events: [Reminded] }) {}

const AccountState = S.Union([
  S.TaggedStruct("Unopened", {}),
  S.TaggedStruct("Open", { owner: S.String, balance: S.Int, reminders: S.Int }),
]);

class Account extends Domain.Aggregate("Account", {
  id: AccountId,
  state: AccountState,
  initial: { _tag: "Unopened" },
  commands: [OpenAccount, Deposit, Remind],
  keyOf: (command) => command.accountId,
  decide: {
    OpenAccount: (_state, command) => [AccountOpened.make({ owner: command.owner })],
    Deposit: (state, command) =>
      state._tag === "Open" ? [MoneyDeposited.make({ amount: command.amount })] : NotOpen.make({}),
    Remind: () => [Reminded.make({})],
  },
  evolve: {
    AccountOpened: (_state, event) => ({ _tag: "Open" as const, owner: event.owner, balance: 0, reminders: 0 }),
    MoneyDeposited: (state, event) =>
      state._tag === "Open" ? { ...state, balance: state.balance + event.amount } : state,
    Reminded: (state) => (state._tag === "Open" ? { ...state, reminders: state.reminders + 1 } : state),
  },
}) {}

class LedgerCreated extends Domain.Event("LedgerCreated", { owner: S.String }) {}
class CreateLedger extends Domain.Command("CreateLedger", {
  input: { accountId: AccountId, owner: S.String },
  events: [LedgerCreated],
}) {}
class Ledger extends Domain.Aggregate("Ledger", {
  id: AccountId,
  state: S.Union([S.TaggedStruct("None", {}), S.TaggedStruct("Created", { owner: S.String })]),
  initial: { _tag: "None" },
  commands: [CreateLedger],
  keyOf: (command) => command.accountId,
  decide: { CreateLedger: (_state, command) => [LedgerCreated.make({ owner: command.owner })] },
  evolve: { LedgerCreated: (_state, event) => ({ _tag: "Created" as const, owner: event.owner }) },
}) {}

const policyRuns = MutableHashMap.empty<string, number>();
const countRun = (id: string) => {
  const run = O.getOrElse(MutableHashMap.get(policyRuns, id), () => 0) + 1;
  MutableHashMap.set(policyRuns, id, run);
  return run;
};
const runsOf = (id: string) => O.getOrElse(MutableHashMap.get(policyRuns, id), () => 0);

class LedgerProvisioning extends Domain.Policy("LedgerProvisioning", { from: Account, on: [AccountOpened] }) {}
const LedgerProvisioningLive = LedgerProvisioning.toLayer(
  Effect.gen(function* () {
    const ledgers = yield* Ledger;
    return Effect.fn(function* ({ source, event }) {
      const run = countRun(source.id);
      if (Str.includes("flaky-")(source.id) && run === 1) return yield* Effect.die("flaky policy run");
      yield* ledgers.send(CreateLedger.make({ accountId: AccountId.make(source.id), owner: event.owner }));
    });
  })
);

class Conformance extends Domain.Model("Conformance", {
  aggregates: [Account, Ledger],
  policies: [LedgerProvisioning],
}) {}

class Impostor extends Domain.Model("Conformance", { aggregates: [Ledger] }) {}

/** One stored event row's provenance and schema version, as a durable platform keeps it. */
export interface EventAudit {
  readonly context: unknown;
  readonly principal: string | null;
  readonly schemaVersion: number;
  readonly sourceKind: string | null;
  readonly tag: string;
}

/** A platform under test, with the layer that provides its requirements once for the suite. */
export interface ConformanceTarget<R, E, PE> {
  /** Reads the stored event rows of one instance, for platforms that expose their storage. */
  readonly auditEvents?: (aggregate: string, id: string) => Effect.Effect<ReadonlyArray<EventAudit>, never, R>;
  /** Provides the platform's requirements (for example an in-process PGlite database). */
  readonly base: Layer.Layer<R, E>;
  /**
   * The platform's clock, for platforms that run on an explicit one: scheduled commands become due only
   * when a scenario advances it, so timing cannot race the asserts. Without it, scenarios wait in real time.
   */
  readonly clock?: ScenarioClock;
  /** Whether a second build sees what the first committed, and two builds share one store. */
  readonly durable: boolean;
  readonly name: string;
  /** Builds a fresh platform instance on the shared backing storage. */
  readonly platform: Layer.Layer<Domain.Platform, PE, R>;
  /** Whether a delivery whose policy run failed is delivered again (InMemory logs and drops it). */
  readonly redelivers: boolean;
  /** Reads a scheduled command's stored status, for platforms that expose their storage. */
  readonly scheduleStatus?: (aggregate: string, id: string, commandId: string) => Effect.Effect<string, never, R>;
}

/** An explicit platform clock a scenario reads and advances. */
export interface ScenarioClock {
  /** Moves the clock forward and runs every scheduled command that became due. */
  readonly advance: (millis: number) => Effect.Effect<void>;
  /** The clock's current time. */
  readonly now: Effect.Effect<DateTime.Utc>;
}

const storeOf = Effect.fnUntraced(function* (aggregate: string) {
  const internals = yield* Internals;
  return yield* Effect.fromOption(O.fromUndefinedOr(internals.aggregates.get(aggregate)));
});

const eventsOf = (store: DomainPlatform.AggregateStore, id: string) =>
  O.match(O.fromUndefinedOr(store.events), {
    onNone: () => Effect.succeed<ReadonlyArray<DomainPlatform.StoredEvent>>([]),
    onSome: (events) => events(id),
  });

const user = { principal: "user_1", sourceKind: "user" } as const;
const asUser = Effect.provideService(CurrentActor, user);

const slowRunnerCeiling = Duration.seconds(15);
const eventually = <A, E, R>(effect: Effect.Effect<A, E, R>, predicate: (value: A) => boolean) =>
  effect.pipe(
    Effect.repeat({ until: predicate, schedule: Schedule.spaced(Duration.millis(20)) }),
    Effect.timeout(slowRunnerCeiling)
  );

const isRemind = S.is(S.Struct(Remind.fields));

const refusing = <E, R>(platform: Layer.Layer<Domain.Platform, E, R>) =>
  Layer.effect(Domain.Platform)(
    Effect.gen(function* () {
      const inner = yield* Domain.Platform;
      const refuseInViewlessModel = (kit: DomainPlatform.AggregateKit): DomainPlatform.AggregateKit => ({
        ...kit,
        handle: (input) =>
          Str.endsWith("-refused")(input.id) && isRemind(input.command)
            ? Effect.succeed({ _tag: "Rejected", rejection: { _tag: "Refused" } })
            : kit.handle(input),
      });
      return Domain.Platform.of({
        keys: inner.keys,
        model: Effect.fn("test.refusing.model")(function* (hosted: DomainPlatform.HostedModel) {
          const host = yield* inner.model(hosted);
          return {
            ...host,
            aggregate: (definition: Domain.Aggregate.Any, kit: DomainPlatform.AggregateKit) =>
              host.aggregate(definition, refuseInViewlessModel(kit)),
          };
        }),
      });
    })
  ).pipe(Layer.provide(platform));

const isOpen = (state: typeof AccountState.Type) => state._tag === "Open";

const elapse = (clock: ScenarioClock | undefined, millis: number) =>
  clock === undefined ? Effect.sleep(Duration.millis(millis)) : clock.advance(millis);

/** Register every conformance scenario for one platform. */
export const conformance = <R, E, PE>(target: ConformanceTarget<R, E, PE>) => {
  const hosted = Conformance.layer(LedgerProvisioningLive).pipe(
    Layer.provideMerge(refusing(target.platform)),
    Layer.provideMerge(target.base),
    Layer.provideMerge(NodeCrypto.layer),
    Layer.provideMerge(RuntimeContext.phantom)
  );
  describe(`Platform conformance: ${target.name}`, () => {
    const perTargetIdPrefix = Str.toLowerCase(Str.replace(/[^A-Za-z0-9]+/g, "-")(target.name));
    const accountId = (name: string) => AccountId.make(`${perTargetIdPrefix}-${name}`);
    const sequentialOnSharedStore = { timeout: Duration.seconds(30), excludeTestServices: true, concurrent: false };
    layer(hosted, sequentialOnSharedStore)("scenarios", (it) => {
      it.effect("an accepted command commits its events and state", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("accepted");
          const receipt = yield* accounts.send(OpenAccount.make({ accountId: id, owner: "ada" })).pipe(asUser);
          strictEqual(receipt.stream, `Account/${id}`);
          strictEqual(receipt.version, 1);
          deepStrictEqual(
            A.map(receipt.events, (event) => event._tag),
            ["AccountOpened"]
          );
          const state1 = yield* accounts.get(id);
          deepStrictEqual(state1, { _tag: "Open", owner: "ada", balance: 0, reminders: 0 });
        })
      );

      it.effect("a duplicate commandId returns the same receipt and commits once", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("duplicate");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "bo" })).pipe(asUser);
          const first = yield* accounts
            .send(Deposit.make({ accountId: id, amount: 5 }), { commandId: "dep-1" })
            .pipe(asUser);
          const second = yield* accounts
            .send(Deposit.make({ accountId: id, amount: 5 }), { commandId: "dep-1" })
            .pipe(asUser);
          deepStrictEqual(second, first);
          strictEqual(first.version, 2);
          const state2 = yield* accounts.get(id);
          deepStrictEqual(state2, { _tag: "Open", owner: "bo", balance: 5, reminders: 0 });
        })
      );

      it.effect("a command id sent again with another input fails with CommandIdReused and applies nothing", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("reused");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "ro" })).pipe(asUser);
          const first = yield* accounts
            .send(Deposit.make({ accountId: id, amount: 5 }), { commandId: "dep-reused" })
            .pipe(asUser);
          const reused = yield* accounts
            .send(Deposit.make({ accountId: id, amount: 6 }), { commandId: "dep-reused" })
            .pipe(asUser, Effect.flip);
          strictEqual(reused._tag, "CommandIdReused");
          deepStrictEqual(reused, Domain.CommandIdReused.make({ commandId: "dep-reused" }));
          const again = yield* accounts
            .send(Deposit.make({ accountId: id, amount: 5 }), { commandId: "dep-reused" })
            .pipe(asUser);
          deepStrictEqual(again, first, "the first input under the id still answers its receipt");
          const state = yield* accounts.get(id);
          deepStrictEqual(state, { _tag: "Open", owner: "ro", balance: 5, reminders: 0 });
        })
      );

      it.effect("the host keeps one key per subject: the first stored wins, and a deleted key is gone", () =>
        Effect.gen(function* () {
          const keys = yield* Effect.flatMap(Domain.Platform, (platform) => platform.keys);
          const subject = accountId("vault-subject");
          const missing = yield* keys.get(subject);
          const created = yield* keys.create(subject, "wrapped-1");
          const raced = yield* keys.create(subject, "wrapped-2");
          const stored = yield* keys.get(subject);
          yield* keys.delete(subject);
          const shredded = yield* keys.get(subject);
          yield* keys.delete(subject);
          const renewed = yield* keys.create(subject, "wrapped-3");
          yield* keys.delete(subject);
          deepStrictEqual(missing, O.none());
          strictEqual(created, "wrapped-1");
          strictEqual(raced, "wrapped-1", "a second create answers the stored key");
          deepStrictEqual(stored, O.some("wrapped-1"));
          deepStrictEqual(shredded, O.none(), "deleting twice is not an error");
          strictEqual(renewed, "wrapped-3", "a shredded subject takes a new key");
        })
      );

      it.effect("a rejection commits nothing", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("rejected");
          const rejection = yield* accounts.send(Deposit.make({ accountId: id, amount: 1 })).pipe(asUser, Effect.flip);
          strictEqual(rejection._tag, "NotOpen");
          const state3 = yield* accounts.get(id);
          deepStrictEqual(state3, { _tag: "Unopened" });
          const opened = yield* accounts.send(OpenAccount.make({ accountId: id, owner: "cy" })).pipe(asUser);
          strictEqual(opened.version, 1);
        })
      );

      it.effect("concurrent sends to one id serialize without gaps", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("concurrent");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "di" })).pipe(asUser);
          const receipts = yield* Effect.forEach(
            A.range(1, 10),
            () => accounts.send(Deposit.make({ accountId: id, amount: 1 })).pipe(asUser),
            { concurrency: "unbounded" }
          );
          deepStrictEqual(
            A.sort(
              A.map(receipts, ({ version }) => version),
              Order.Number
            ),
            A.range(2, 11)
          );
          const state4 = yield* accounts.get(id);
          deepStrictEqual(state4, { _tag: "Open", owner: "di", balance: 10, reminders: 0 });
        })
      );

      it.effect("a policy reacts to an event and sends a command to another aggregate", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const ledgers = yield* Ledger;
          const id = accountId("policy");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "eve" })).pipe(asUser);
          const ledger = yield* eventually(ledgers.get(id), (state) => state._tag === "Created");
          deepStrictEqual(ledger, { _tag: "Created", owner: "eve" });
        })
      );

      it.effect("a scheduled command fires once and unschedule fails correctly", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("scheduled");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "fay" })).pipe(asUser);
          const scheduled = yield* accounts.schedule(Remind.make({ accountId: id }), {
            after: "150 millis",
            commandId: "remind-1",
          });
          strictEqual(scheduled.commandId, "remind-1");
          yield* elapse(target.clock, 150);
          yield* eventually(accounts.get(id), (state) => state._tag === "Open" && state.reminders >= 1);
          yield* elapse(target.clock, 300);
          const state5 = yield* accounts.get(id);
          deepStrictEqual(state5, { _tag: "Open", owner: "fay", balance: 0, reminders: 1 });

          const executed = yield* accounts.unschedule(id, "remind-1").pipe(Effect.flip);
          strictEqual(executed._tag, "AlreadyExecuted");
          const again = yield* accounts.schedule(Remind.make({ accountId: id }), {
            after: "1 second",
            commandId: "remind-1",
          });
          strictEqual(again.commandId, "remind-1");
          yield* elapse(target.clock, 1000);
          yield* eventually(accounts.get(id), (state) => state._tag === "Open" && state.reminders === 2);

          yield* accounts.schedule(Remind.make({ accountId: id }), { after: "1 hour", commandId: "remind-2" });
          yield* accounts.unschedule(id, "remind-2");
          const cancelled = yield* accounts.unschedule(id, "remind-2").pipe(Effect.flip);
          strictEqual(cancelled._tag, "AlreadyCancelled");
          const never = yield* accounts.unschedule(id, "remind-never").pipe(Effect.flip);
          strictEqual(never._tag, "NotScheduled");

          const now = yield* target.clock?.now ?? DateTime.now;
          const dueAtPointInTime = DateTime.add(now, { milliseconds: 100 });
          yield* accounts.schedule(Remind.make({ accountId: id }), { at: dueAtPointInTime, commandId: "remind-at" });
          yield* elapse(target.clock, 100);
          yield* eventually(accounts.get(id), (state) => state._tag === "Open" && state.reminders >= 3);

          yield* accounts.schedule(Remind.make({ accountId: id }), { after: "1 second", commandId: "remind-3" });
          yield* accounts.unschedule(id, "remind-3");
          yield* elapse(target.clock, 1300);
          const state6 = yield* accounts.get(id);
          deepStrictEqual(
            state6,
            { _tag: "Open", owner: "fay", balance: 0, reminders: 3 },
            "the 1 second delay is wide so a loaded runner on a wall clock unschedules before the due time"
          );
        })
      );

      it.effect("hosting another model under the same name fails", () =>
        Effect.gen(function* () {
          const cause = yield* Layer.build(Impostor.layer(Layer.empty)).pipe(
            Effect.scoped,
            Effect.sandbox,
            Effect.flip
          );
          expect(cause.pipe(Cause.pretty)).toContain("Model Conformance is hosted twice on one platform");
        })
      );

      it.effect(
        target.durable
          ? "committed state survives building the model a second time"
          : "a second build starts from empty storage",
        () =>
          Effect.gen(function* () {
            const accounts = yield* Account;
            const id = accountId("durable");
            yield* accounts.send(OpenAccount.make({ accountId: id, owner: "gus" })).pipe(asUser);
            yield* accounts.send(Deposit.make({ accountId: id, amount: 7 })).pipe(asUser);
            const freshRefusingPlatform = target.platform.pipe(refusing, Layer.fresh);
            const rebuilt = yield* Effect.gen(function* () {
              const context = yield* Layer.build(
                Conformance.layer(LedgerProvisioningLive).pipe(Layer.provide(freshRefusingPlatform))
              );
              return yield* Context.get(context, Account).get(id);
            }).pipe(Effect.scoped);
            deepStrictEqual(
              rebuilt,
              target.durable ? { _tag: "Open", owner: "gus", balance: 7, reminders: 0 } : { _tag: "Unopened" }
            );
          })
      );

      it.effect("scheduled and directly sent commands have independent execution ids", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("sent-early");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "jay" })).pipe(asUser);
          yield* accounts.schedule(Remind.make({ accountId: id }), { after: "100 millis", commandId: "early" });
          yield* accounts.send(Remind.make({ accountId: id }), { commandId: "early" }).pipe(asUser);
          yield* elapse(target.clock, 400);
          if (target.scheduleStatus !== undefined) {
            const scheduleStatus = target.scheduleStatus;
            const status = yield* eventually(scheduleStatus("Account", id, "early"), (value) => value === "executed");
            strictEqual(status, "executed", "waits for the fire itself, so a loaded runner cannot race the asserts");
          }
          const state = yield* accounts.get(id);
          deepStrictEqual(state, { _tag: "Open", owner: "jay", balance: 0, reminders: 2 });
          const executed = yield* accounts.unschedule(id, "early").pipe(Effect.flip);
          strictEqual(executed._tag, "AlreadyExecuted");
        })
      );

      it.effect("a refused arming remains cancellable and its name can be rearmed", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const id = accountId("refused");
          const commandId = "refused-remind";
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "kim" })).pipe(asUser);
          yield* accounts.schedule(Remind.make({ accountId: id }), { after: "50 millis", commandId });
          yield* elapse(target.clock, 50);
          if (target.scheduleStatus !== undefined) {
            const scheduleStatus = target.scheduleStatus;
            const status = yield* eventually(scheduleStatus("Account", id, commandId), (value) => value === "rejected");
            strictEqual(status, "rejected", "waits for the fire itself, so a loaded runner cannot race the asserts");
          } else {
            yield* elapse(target.clock, 1000);
          }
          const state = yield* accounts.get(id);
          deepStrictEqual(
            state,
            { _tag: "Open", owner: "kim", balance: 0, reminders: 0 },
            "the refusing platform rejects the scheduled Remind: scheduled commands cannot declare rejections"
          );
          yield* accounts.unschedule(id, commandId);
          const cancelled = yield* accounts.unschedule(id, commandId).pipe(Effect.flip);
          strictEqual(
            cancelled._tag,
            "AlreadyCancelled",
            "the failed arming has no receipt; its retained name can still be cancelled"
          );
          const again = yield* accounts.schedule(Remind.make({ accountId: id }), { after: "1 hour", commandId });
          strictEqual(again.commandId, commandId);
          yield* accounts.unschedule(id, commandId);
        })
      );

      it.effect(
        target.redelivers
          ? "a policy run that fails is delivered again and its command applies once"
          : "a policy run that fails is dropped",
        () =>
          Effect.gen(function* () {
            const accounts = yield* Account;
            const ledgers = yield* Ledger;
            const id = accountId("flaky-ledger");
            yield* accounts.send(OpenAccount.make({ accountId: id, owner: "lee" })).pipe(asUser);
            if (target.redelivers) {
              const ledger = yield* eventually(ledgers.get(id), (state) => state._tag === "Created");
              deepStrictEqual(ledger, { _tag: "Created", owner: "lee" });
              yield* Effect.sleep(Duration.millis(200));
              strictEqual(runsOf(id), 2);
            } else {
              yield* Effect.sleep(Duration.millis(300));
              strictEqual(runsOf(id), 1);
            }
            const store = yield* storeOf("Ledger");
            const events = yield* eventsOf(store, id);
            strictEqual(A.length(events), target.redelivers ? 1 : 0);
          })
      );

      if (target.durable) {
        it.effect("two platform builds on one store run each policy delivery once", () =>
          Effect.gen(function* () {
            const here = yield* Account;
            const ledgers = yield* Ledger;
            const context = yield* Layer.build(
              Conformance.layer(LedgerProvisioningLive).pipe(Layer.provide(target.platform.pipe(refusing, Layer.fresh)))
            );
            const there = Context.get(context, Account);
            const ids = A.map(A.range(1, 12), (n) => accountId(`burst-${n}`));
            yield* Effect.forEach(
              ids,
              (id, n) =>
                (n % 2 === 0 ? here : there).send(OpenAccount.make({ accountId: id, owner: "mo" })).pipe(asUser),
              { concurrency: "unbounded", discard: true }
            );
            yield* Effect.forEach(ids, (id) => eventually(ledgers.get(id), (state) => state._tag === "Created"), {
              concurrency: 1,
              discard: true,
            });
            yield* Effect.sleep(Duration.millis(300));
            deepStrictEqual(
              A.map(ids, runsOf),
              A.map(ids, () => 1)
            );
          }).pipe(Effect.scoped)
        );
      }

      it.effect("seeded events build state and never trigger policies", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const ledgers = yield* Ledger;
          const internals = yield* Internals;
          const store = yield* storeOf("Account");
          const seed = yield* Effect.fromOption(O.fromUndefinedOr(store.seed));
          const id = accountId("seeded");
          const opened = yield* internals.kernel.encodeEvent(AccountOpened.make({ owner: "nia" }));
          yield* seed(id, [opened]);
          const state = yield* accounts.get(id);
          deepStrictEqual(state, { _tag: "Open", owner: "nia", balance: 0, reminders: 0 });
          const events = yield* eventsOf(store, id);
          deepStrictEqual(
            A.map(events, ({ envelope }) => [envelope.seq, envelope.commandId]),
            [[1, `seed:${id}:0`]]
          );
          yield* Effect.sleep(Duration.millis(200));
          const ledger = yield* ledgers.get(id);
          deepStrictEqual(ledger, { _tag: "None" });
          strictEqual(runsOf(id), 0);
        })
      );

      it.effect("changes and tail stream what is stored, then what commits next", () =>
        Effect.gen(function* () {
          const accounts = yield* Account;
          const store = yield* storeOf("Account");
          const id = accountId("streamed");
          yield* accounts.send(OpenAccount.make({ accountId: id, owner: "oli" })).pipe(asUser);
          const current = yield* Stream.runCollect(store.changes(id).pipe(Stream.take(1)));
          deepStrictEqual(
            A.map(current, ({ version }) => version),
            [1]
          );
          const changes = yield* Stream.runCollect(store.changes(id).pipe(Stream.take(2))).pipe(Effect.forkChild);
          const tail = yield* Stream.runCollect(store.tail(id, 0).pipe(Stream.take(2))).pipe(Effect.forkChild);
          yield* Effect.sleep(Duration.millis(100));
          yield* accounts.send(Deposit.make({ accountId: id, amount: 4 })).pipe(asUser);
          const versions = yield* Fiber.join(changes);
          const events = yield* Fiber.join(tail);
          deepStrictEqual(
            A.map(versions, ({ version }) => version),
            [1, 2]
          );
          deepStrictEqual(
            A.map(events, ({ envelope }) => envelope.seq),
            [1, 2]
          );
        })
      );

      const auditEvents = target.auditEvents;
      if (auditEvents !== undefined) {
        it.effect("event rows hold the request context and each class's schema version", () =>
          Effect.gen(function* () {
            const accounts = yield* Account;
            const id = accountId("audited");
            yield* accounts.send(OpenAccount.make({ accountId: id, owner: "hal" })).pipe(asUser);
            yield* accounts
              .send(Deposit.make({ accountId: id, amount: 3 }))
              .pipe(Effect.provideService(CurrentActor, { principal: "sync", sourceKind: "system" }));
            const rows = yield* auditEvents("Account", id);
            deepStrictEqual(rows, [
              {
                tag: "AccountOpened",
                schemaVersion: 1,
                principal: "user_1",
                sourceKind: "user",
                context: { "Conformance/CurrentActor": user },
              },
              {
                tag: "MoneyDeposited",
                schemaVersion: 2,
                principal: "sync",
                sourceKind: "system",
                context: { "Conformance/CurrentActor": { principal: "sync", sourceKind: "system" } },
              },
            ]);
            const final = yield* accounts.get(id);
            assertTrue(isOpen(final));
          })
        );
      }
    });
  });
};
