import { it } from "@beep/test-runner";
import {
  BunSqliteTestDriver,
  makePgliteSqlTestLayer,
  makePgliteTestcontainerResource,
  makeSqlTestLayer,
  NodeSqliteTestDriver,
  PgExternalTestDriver,
  provideScopedLayer,
  SqlTestHarnessError,
  TestDatabaseInfo,
} from "@beep/test-utils";
import { A } from "@beep/utils";
import { describe, expect, vi } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as O from "effect/Option";
import * as Queue from "effect/Queue";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as TestClock from "effect/testing/TestClock";

const BodyRow = S.Struct({ body: S.String });

const nodeRuntimeEffectIt = it.effect.skipIf(process.versions.bun !== undefined);

const connectionAttempt = vi.fn(() => undefined);

vi.doMock("@effect/sql-pg", (importOriginal) =>
  importOriginal<typeof import("@effect/sql-pg")>().then((actual) => ({
    ...actual,
    PgClient: {
      ...actual.PgClient,
      makeClient: () =>
        Effect.suspend(() => {
          connectionAttempt();
          return Effect.fail("offline PostgreSQL refusal");
        }),
    },
  }))
);

vi.doMock("pg", () => ({
  Client: class {
    readonly connection = { stream: { destroy: () => undefined } };

    connect = () => Promise.reject("offline PostgreSQL refusal");
    end = () => Promise.resolve();
    query = () => Promise.resolve();
  },
}));

vi.doMock("testcontainers", () => ({
  GenericContainer: class {
    static fromDockerfile = () => ({
      build: () => Promise.resolve(),
    });

    withEnvironment = () => this;
    withExposedPorts = () => this;
    withStartupTimeout = () => this;
    withWaitStrategy = () => this;
    start = () => Promise.reject("offline container startup refusal");
  },
  Wait: {
    forListeningPorts: () => ({}),
  },
}));

const migrate = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  yield* sql`
    CREATE TABLE offline_notes (
      id INTEGER PRIMARY KEY,
      body TEXT NOT NULL
    )
  `;
});

const seed = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  yield* sql`
    INSERT INTO offline_notes (id, body)
    VALUES (1, 'alpha'), (2, 'beta')
  `;
});

const readOfflineFixture = Effect.fnUntraced(function* () {
  const info = yield* TestDatabaseInfo;
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const rows = yield* SqlSchema.findAll({
    Request: S.Void,
    Result: BodyRow,
    execute: () => sql`
    SELECT body
    FROM offline_notes
    ORDER BY id ASC
  `,
  })();

  return {
    bodies: A.map(rows, (row) => row.body),
    databasePath: info.databasePath,
    driver: info.driver,
    tempDir: info.tempDir,
  };
});

describe("SqlTest offline coverage", () => {
  it.effect("provisions Node SQLite and runs migrate and seed hooks", () =>
    Effect.gen(function* () {
      const result = yield* readOfflineFixture().pipe(
        provideScopedLayer(
          makeSqlTestLayer({
            config: undefined,
            driver: NodeSqliteTestDriver,
            hooks: { migrate, seed },
          })
        )
      );

      expect(result.driver).toBe("node-sqlite");
      expect(result.bodies).toEqual(["alpha", "beta"]);
      result.databasePath.pipe(O.isSome, assertTrue);
      result.tempDir.pipe(O.isSome, assertTrue);
    })
  );

  it.effect("maps migrate and seed hook failures to their lifecycle phases", () =>
    Effect.gen(function* () {
      const migrateExit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: undefined,
              driver: NodeSqliteTestDriver,
              hooks: { migrate: Effect.fail("offline migrate failure") },
            })
          )
        )
      );
      const seedExit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: undefined,
              driver: NodeSqliteTestDriver,
              hooks: { seed: Effect.fail("offline seed failure") },
            })
          )
        )
      );

      migrateExit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(migrateExit)) {
        const failure = Cause.squash(migrateExit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("node-sqlite");
          expect(failure.phase).toBe("migrate");
        }
      }

      seedExit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(seedExit)) {
        const failure = Cause.squash(seedExit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("node-sqlite");
          expect(failure.phase).toBe("seed");
        }
      }
    })
  );

  it.effect("uses auto-selected in-process PGLite with no database environment", () =>
    Effect.gen(function* () {
      const result = yield* readOfflineFixture().pipe(
        provideScopedLayer(makePgliteSqlTestLayer({ hooks: { migrate, seed } })),
        provideScopedLayer(ConfigProvider.layer(ConfigProvider.fromUnknown({})))
      );

      expect(result.driver).toBe("pglite-inprocess");
      expect(result.bodies).toEqual(["alpha", "beta"]);
      result.databasePath.pipe(O.isSome, assertTrue);
      result.tempDir.pipe(O.isSome, assertTrue);
    })
  );

  it.effect("maps an auto-selected invalid external URL before network access", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(makePgliteSqlTestLayer()),
          provideScopedLayer(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({
                BEEP_TEST_DATABASE_URL: "not a postgres url",
              })
            )
          )
        )
      );

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pg-external");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );

  it.effect("maps in-process PGLite extension setup failures", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makePgliteSqlTestLayer({
              inProcess: {
                extensions: {
                  offlineFailure: {
                    name: "offline-failure",
                    setup: () => Promise.reject("offline extension failure"),
                  },
                },
              },
              mode: "in-process",
            })
          )
        )
      );

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-inprocess");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );

  it.effect("maps mocked Testcontainers startup failure without Docker", () =>
    Effect.gen(function* () {
      const exit = yield* makePgliteTestcontainerResource().pipe(Effect.scoped, Effect.exit);

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-testcontainers");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );

  nodeRuntimeEffectIt("maps Bun SQLite provisioning failure under the Node coverage runtime", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: undefined,
              driver: BunSqliteTestDriver,
            })
          )
        )
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("bun-sqlite");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );

  nodeRuntimeEffectIt("maps mocked external PostgreSQL refusal with virtual retry time", () =>
    Effect.gen(function* () {
      const scheduled = yield* Effect.acquireRelease(Queue.unbounded<Duration.Input>(), Queue.shutdown);
      const clock = yield* Clock.Clock;
      const observedClock: Clock.Clock = {
        ...clock,
        sleep: (duration) =>
          Effect.suspend(() => {
            Queue.offerUnsafe(scheduled, duration);
            return clock.sleep(duration);
          }),
      };
      const initialAttempts = connectionAttempt.mock.calls.length;
      const fiber = yield* Effect.void.pipe(
        provideScopedLayer(
          makeSqlTestLayer({
            config: {
              connectionUri: "postgres://postgres:postgres@127.0.0.1:5432/offline",
              connectTimeoutMs: 1,
              isolation: "none",
            },
            driver: PgExternalTestDriver,
          })
        ),
        Effect.provideService(Clock.Clock, observedClock),
        Effect.exit,
        Effect.forkChild
      );

      const advanceEachRequestedSleep = Effect.forever(
        Effect.gen(function* () {
          const duration = yield* Queue.take(scheduled);
          expect(Duration.toMillis(Duration.fromInputUnsafe(duration))).toBe(250);
          yield* Effect.log("SQL retry phase: advance requested sleep");
          yield* TestClock.adjust(duration);
        })
      );
      const exit = yield* Fiber.join(fiber).pipe(Effect.raceFirst(advanceEachRequestedSleep));
      expect(connectionAttempt.mock.calls.length - initialAttempts).toBe(21);

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pg-external");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );

  it.effect("maps an unparsable external PostgreSQL connection URI", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: {
                connectionUri: "postgres://postgres@[offline]:5432/offline",
                isolation: "none",
              },
              driver: PgExternalTestDriver,
            })
          )
        )
      );

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(SqlTestHarnessError.is(failure)).toBe(true);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pg-external");
          expect(failure.phase).toBe("provision");
          expect(failure.message).toContain("Invalid external PostgreSQL connection URI.");
        }
      }
    })
  );
});
