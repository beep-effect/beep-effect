import { it } from "@beep/test-runner";
import {
  assertSchemaArbitraryDecodesToSelf,
  BunSqliteTestDriver,
  fcRuns,
  makePgliteIntegrationGate,
  makePgliteSqlTestLayer,
  makePgliteTestcontainerResource,
  makeSqlTestLayer,
  NodeSqliteTestDriver,
  PgExternalConnectionUri,
  PgExternalTestDriver,
  PgExternalTestDriverConfig,
  PgliteSqlTestLayerMode,
  PgliteTestcontainersTestDriver,
  PgliteTestcontainersTestDriverConfig,
  provideScopedLayer,
  SqlTestHarnessError,
  TestDatabaseInfo,
  TestDatabaseInfoShape,
} from "@beep/test-utils";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { vi } from "vitest";
import type { SqlTestHooks } from "@beep/test-utils";

const ValueRow = S.Struct({ value: S.String });

const decodeUnknownSqlTestHarnessError = S.decodeUnknownEffect(SqlTestHarnessError);
const encodeUnknownPgExternalConnectionUri = S.encodeUnknownEffect(PgExternalConnectionUri);
const encodeUnknownPgExternalTestDriverConfig = S.encodeUnknownEffect(PgExternalTestDriverConfig);
const encodeUnknownPgliteSqlTestLayerMode = S.encodeUnknownEffect(PgliteSqlTestLayerMode);
const encodeUnknownPgliteTestcontainersTestDriverConfig = S.encodeUnknownEffect(PgliteTestcontainersTestDriverConfig);
const encodeUnknownSqlTestHarnessError = S.encodeUnknownEffect(SqlTestHarnessError);
const encodeUnknownTestDatabaseInfoShape = S.encodeUnknownEffect(TestDatabaseInfoShape);

const sqlTransportMock = vi.hoisted(() => ({
  builds: 0,
  connections: 0,
  ends: 0,
  queries: 0,
  rejectStart: false,
  rejectStop: false,
  starts: 0,
  stops: 0,
}));

vi.mock("testcontainers", () => {
  class MockStartedContainer {
    getHost(): string {
      return "127.0.0.1";
    }

    getId(): string {
      return "container-fixture";
    }

    getMappedPort(port: number): number {
      return port;
    }

    stop(): Promise<void> {
      sqlTransportMock.stops += 1;
      return sqlTransportMock.rejectStop ? Promise.reject(new Error("fixture teardown failure")) : Promise.resolve();
    }
  }

  class MockGenericContainer {
    static fromDockerfile(): { readonly build: () => Promise<void> } {
      return {
        build: () => {
          sqlTransportMock.builds += 1;
          return Promise.resolve();
        },
      };
    }

    withEnvironment(): this {
      return this;
    }

    withExposedPorts(): this {
      return this;
    }

    withStartupTimeout(): this {
      return this;
    }

    withWaitStrategy(): this {
      return this;
    }

    start(): Promise<MockStartedContainer> {
      sqlTransportMock.starts += 1;
      return sqlTransportMock.rejectStart
        ? Promise.reject(new Error("fixture start failure"))
        : Promise.resolve(new MockStartedContainer());
    }
  }

  return {
    GenericContainer: MockGenericContainer,
    Wait: {
      forListeningPorts: () => ({}),
    },
  };
});

vi.mock("pg", (importOriginal) =>
  importOriginal<typeof import("pg")>().then((actual) => {
    class MockClient {
      connect(): Promise<void> {
        sqlTransportMock.connections += 1;
        return Promise.resolve();
      }

      end(): Promise<void> {
        sqlTransportMock.ends += 1;
        return Promise.resolve();
      }

      query(): Promise<{ readonly rows: ReadonlyArray<{ readonly one: number }> }> {
        sqlTransportMock.queries += 1;
        return Promise.resolve({ rows: [{ one: 1 }] });
      }
    }

    return { ...actual, Client: MockClient };
  })
);

const isBunRuntime = process.versions.bun !== undefined;
const isCoverageRatchetRun = import.meta.env.VITEST_COVERAGE_RATCHET === "1";
const localSqliteIt = it.effect.skipIf(isCoverageRatchetRun && !isBunRuntime);
const nodeRuntimeIt = it.skipIf(isBunRuntime);
const nodeRuntimeEffectIt = it.effect.skipIf(isBunRuntime);
const expectedDriver = isBunRuntime ? "bun-sqlite" : "node-sqlite";

const assertSchemaArbitraryRoundTrips = Effect.fn("assertSchemaArbitraryRoundTrips")(function* <
  Schema extends S.Codec<unknown>,
>(schema: Schema, value: Schema["Type"]) {
  const encoded = yield* S.encodeEffect(schema)(value);
  const decoded = yield* S.decodeEffect(schema)(encoded);
  expect(S.toEquivalence(schema)(decoded, value)).toBe(true);
});

const makeLayer = <MigrateError = never, SeedError = never>(hooks?: SqlTestHooks<MigrateError, SeedError>) =>
  isBunRuntime
    ? makeSqlTestLayer(
        hooks === undefined
          ? {
              config: undefined,
              driver: BunSqliteTestDriver,
            }
          : {
              config: undefined,
              driver: BunSqliteTestDriver,
              hooks,
            }
      )
    : makeSqlTestLayer(
        hooks === undefined
          ? {
              config: undefined,
              driver: NodeSqliteTestDriver,
            }
          : {
              config: undefined,
              driver: NodeSqliteTestDriver,
              hooks,
            }
      );

const doesTableExist = Effect.fn("SqlTest.doesTableExist")(function* (tableName: string) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const rows = yield* sql`
      SELECT name
      FROM sqlite_master
      WHERE type = 'table' AND name = ${tableName}
  `;
  return A.isReadonlyArrayNonEmpty(rows);
});

describe("SqlTest", () => {
  it.effect(
    "provisions and releases PGLite container resources through the transport boundary",
    Effect.fnUntraced(function* () {
      sqlTransportMock.builds = 0;
      sqlTransportMock.connections = 0;
      sqlTransportMock.ends = 0;
      sqlTransportMock.queries = 0;
      sqlTransportMock.rejectStart = false;
      sqlTransportMock.rejectStop = false;
      sqlTransportMock.starts = 0;
      sqlTransportMock.stops = 0;

      const resource = yield* Effect.scoped(
        makePgliteTestcontainerResource({
          database: "fixture_db",
          internalPort: 5432,
          password: "fixture-password",
          username: "fixture-user",
        })
      );
      const connectionUri = new URL(resource.connectionUri);

      expect(resource.host).toBe("127.0.0.1");
      expect(resource.port).toBe(5432);
      expect(resource.container.getId()).toBe("container-fixture");
      expect(connectionUri.pathname).toBe("/fixture_db");
      expect(connectionUri.username).toBe("fixture-user");

      sqlTransportMock.rejectStop = true;
      const resourceWithFailedRelease = yield* Effect.scoped(
        makePgliteTestcontainerResource({
          database: "fixture_db",
          internalPort: 5432,
          password: "fixture-password",
          username: "fixture-user",
        })
      );

      expect(resourceWithFailedRelease.container.getId()).toBe("container-fixture");
      sqlTransportMock.rejectStart = true;
      const failedStart = yield* makePgliteTestcontainerResource().pipe(Effect.scoped, Effect.exit);

      failedStart.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(failedStart)) {
        const failure = Cause.squash(failedStart.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-testcontainers");
          expect(failure.phase).toBe("provision");
        }
      }

      expect(sqlTransportMock).toEqual({
        builds: 1,
        connections: 2,
        ends: 2,
        queries: 2,
        rejectStart: true,
        rejectStop: true,
        starts: 3,
        stops: 2,
      });
    })
  );

  it.effect(
    "constructs runtime driver layers and rejects invalid resource configuration before Docker access",
    Effect.fnUntraced(function* () {
      expect(Layer.isLayer(BunSqliteTestDriver.makeLayer(undefined))).toBe(true);
      expect(Layer.isLayer(NodeSqliteTestDriver.makeLayer(undefined))).toBe(true);

      const exit = yield* makePgliteTestcontainerResource({ internalPort: 0 }).pipe(Effect.scoped, Effect.exit);
      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);
        expect(failure).toBeInstanceOf(SqlTestHarnessError);
      }
    })
  );

  nodeRuntimeEffectIt(
    "keeps explicit in-process mode authoritative over an external database environment value",
    Effect.fnUntraced(function* () {
      const layer = makePgliteSqlTestLayer({ mode: "in-process" }).pipe(
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              BEEP_TEST_DATABASE_URL: "postgres://user:pass@127.0.0.1:1/ignored",
            })
          )
        )
      );
      const info = yield* layer.pipe(
        Layer.build,
        Effect.map((services) => Context.get(services, TestDatabaseInfo)),
        Effect.scoped
      );

      expect(info.driver).toBe("pglite-inprocess");
    })
  );

  nodeRuntimeEffectIt(
    "runs migrate and seed hooks through the Docker-free in-process driver",
    Effect.fnUntraced(function* () {
      const values = yield* Effect.gen(function* () {
        const sql = (yield* SqlClient.SqlClient).withoutTransforms();
        const rows = yield* SqlSchema.findAll({
          Request: S.Void,
          Result: ValueRow,
          execute: () => sql`
          SELECT value
          FROM seeded_values
          ORDER BY value ASC
        `,
        })();

        return pipe(
          rows,
          A.map((row) => row.value)
        );
      }).pipe(
        provideScopedLayer(
          makePgliteSqlTestLayer({
            hooks: {
              migrate: Effect.gen(function* () {
                const sql = (yield* SqlClient.SqlClient).withoutTransforms();
                yield* sql`
                  CREATE TABLE seeded_values (
                    value TEXT NOT NULL
                  )
                `;
              }),
              seed: Effect.gen(function* () {
                const sql = (yield* SqlClient.SqlClient).withoutTransforms();
                yield* sql`
                  INSERT INTO seeded_values (value)
                  VALUES ('alpha'), ('beta')
                `;
              }),
            },
            mode: "in-process",
          })
        )
      );

      expect(values).toEqual(["alpha", "beta"]);
    })
  );

  nodeRuntimeEffectIt(
    "wraps Docker-free in-process hook failures in typed harness errors",
    Effect.fnUntraced(function* () {
      const migrateExit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makePgliteSqlTestLayer({
              hooks: { migrate: Effect.fail("migrate fixture failure") },
              mode: "in-process",
            })
          )
        )
      );
      const seedExit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makePgliteSqlTestLayer({
              hooks: { seed: Effect.fail("seed fixture failure") },
              mode: "in-process",
            })
          )
        )
      );

      expect(Exit.isFailure(migrateExit)).toBe(true);
      if (Exit.isFailure(migrateExit)) {
        const failure = Cause.squash(migrateExit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-inprocess");
          expect(failure.phase).toBe("migrate");
        }
      }

      expect(Exit.isFailure(seedExit)).toBe(true);
      if (Exit.isFailure(seedExit)) {
        const failure = Cause.squash(seedExit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-inprocess");
          expect(failure.phase).toBe("seed");
        }
      }
    })
  );

  localSqliteIt(
    "creates a fresh SQLite database for each locally provided layer",
    Effect.fnUntraced(function* () {
      const createTable = Effect.gen(function* () {
        const sql = (yield* SqlClient.SqlClient).withoutTransforms();
        yield* sql`
          CREATE TABLE notes (
            id INTEGER PRIMARY KEY,
            body TEXT NOT NULL
          )
        `;
        yield* sql`
          INSERT INTO notes (body)
          VALUES ('first')
        `;

        return yield* doesTableExist("notes");
      }).pipe(provideScopedLayer(makeLayer()));

      const createdTable = yield* createTable;
      expect(createdTable).toBe(true);
      const tableExistsAfterFreshProvision = yield* doesTableExist("notes").pipe(provideScopedLayer(makeLayer()));
      expect(tableExistsAfterFreshProvision).toBe(false);
    })
  );

  localSqliteIt(
    "runs migrate and seed hooks before the test effect executes",
    Effect.fnUntraced(function* () {
      const result = yield* Effect.gen(function* () {
        const info = yield* TestDatabaseInfo;
        const fs = yield* FileSystem.FileSystem;
        const sql = (yield* SqlClient.SqlClient).withoutTransforms();
        const databasePath = yield* Effect.fromOption(info.databasePath).pipe(Effect.orDie);
        const tempDir = yield* Effect.fromOption(info.tempDir).pipe(Effect.orDie);

        const rows = yield* SqlSchema.findAll({
          Request: S.Void,
          Result: ValueRow,
          execute: () => sql`
          SELECT value
          FROM seeded_values
          ORDER BY value ASC
        `,
        })();

        return {
          databasePathExists: yield* fs.exists(databasePath),
          driver: info.driver,
          tempDirExists: yield* fs.exists(tempDir),
          values: pipe(
            rows,
            A.map((row) => row.value)
          ),
        };
      }).pipe(
        provideScopedLayer(
          makeLayer({
            migrate: Effect.gen(function* () {
              const sql = (yield* SqlClient.SqlClient).withoutTransforms();
              yield* sql`
                CREATE TABLE seeded_values (
                  value TEXT NOT NULL
                )
              `;
            }),
            seed: Effect.gen(function* () {
              const sql = (yield* SqlClient.SqlClient).withoutTransforms();
              yield* sql`
                INSERT INTO seeded_values (value)
                VALUES ('alpha'), ('beta')
              `;
            }),
          })
        )
      );

      expect(result.driver).toBe(expectedDriver);
      expect(result.databasePathExists).toBe(true);
      expect(result.tempDirExists).toBe(true);
      expect(result.values).toEqual(["alpha", "beta"]);
    })
  );

  localSqliteIt(
    "wraps hook failures in a typed harness error",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeLayer({
              migrate: Effect.fail("boom"),
            })
          )
        )
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.phase).toBe("migrate");
          expect(failure.driver).toBe(expectedDriver);
        }
      }
    })
  );

  localSqliteIt(
    "wraps seed hook failures in a typed harness error",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeLayer({
              seed: Effect.fail("boom"),
            })
          )
        )
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.phase).toBe("seed");
          expect(failure.driver).toBe(expectedDriver);
        }
      }
    })
  );

  localSqliteIt(
    "removes the temporary SQLite directory when the layer scope closes",
    Effect.fnUntraced(function* () {
      const scope = yield* Effect.acquireRelease(Scope.make(), (scope, exit) => Scope.close(scope, exit));
      const services = yield* Layer.buildWithScope(makeLayer(), scope);
      const info = Context.get(services, TestDatabaseInfo);
      const fs = Context.get(services, FileSystem.FileSystem);
      const tempDir = yield* Effect.fromOption(info.tempDir).pipe(Effect.orDie);

      const exists1 = yield* fs.exists(tempDir);
      expect(exists1).toBe(true);
      yield* Scope.close(scope, Exit.void);
      const exists2 = yield* fs.exists(tempDir);
      expect(exists2).toBe(false);
    })
  );

  it.effect(
    "rejects invalid PGLite driver config as a typed harness error",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: { internalPort: 0 },
              driver: PgliteTestcontainersTestDriver,
            })
          )
        )
      );

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.phase).toBe("provision");
          expect(failure.driver).toBe("pglite-testcontainers");
        }
      }
    })
  );

  it.effect(
    "uses a generated PGLite Testcontainers password by default",
    Effect.fnUntraced(function* () {
      sqlTransportMock.rejectStart = false;
      sqlTransportMock.rejectStop = false;

      const resource = yield* Effect.scoped(makePgliteTestcontainerResource());

      expect(resource.config.username).toBe("postgres");
      expect(resource.config.database).toBe("postgres");
      expect(resource.config.password).not.toBe("postgres");
      expect(resource.config.password.length).toBeGreaterThan(20);
    })
  );

  it.effect(
    "rejects invalid external PostgreSQL connection URIs as typed harness errors",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        Effect.void.pipe(
          provideScopedLayer(
            makeSqlTestLayer({
              config: { connectionUri: "not a postgres url" },
              driver: PgExternalTestDriver,
            })
          )
        )
      );

      exit.pipe(Exit.isFailure, assertTrue);
      if (Exit.isFailure(exit)) {
        const failure = Cause.squash(exit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.phase).toBe("provision");
          expect(failure.driver).toBe("pg-external");
        }
      }
    })
  );

  it("derives SQL schema arbitrary values accepted by their schemas", () => {
    assertSchemaArbitraryDecodesToSelf(PgExternalConnectionUri, { runs: 10 });
    assertSchemaArbitraryDecodesToSelf(PgliteSqlTestLayerMode, { runs: 10 });
    assertSchemaArbitraryDecodesToSelf(TestDatabaseInfoShape, { runs: 10 });
    assertSchemaArbitraryDecodesToSelf(PgliteTestcontainersTestDriverConfig, { runs: 10 });
    assertSchemaArbitraryDecodesToSelf(PgExternalTestDriverConfig, { runs: 10 });
  });

  it.effect.prop(
    "round-trips SQL schema arbitraries through their encoded shape",
    [
      Arbitrary.schema(PgExternalConnectionUri),
      Arbitrary.schema(PgliteSqlTestLayerMode),
      Arbitrary.schema(TestDatabaseInfoShape),
      Arbitrary.schema(PgliteTestcontainersTestDriverConfig),
      Arbitrary.schema(PgExternalTestDriverConfig),
    ],
    ([uri, mode, info, pglite, external]) =>
      Effect.gen(function* () {
        yield* assertSchemaArbitraryRoundTrips(PgExternalConnectionUri, uri);
        yield* assertSchemaArbitraryRoundTrips(PgliteSqlTestLayerMode, mode);
        yield* assertSchemaArbitraryRoundTrips(TestDatabaseInfoShape, info);
        yield* assertSchemaArbitraryRoundTrips(PgliteTestcontainersTestDriverConfig, pglite);
        yield* assertSchemaArbitraryRoundTrips(PgExternalTestDriverConfig, external);
      }),
    { arbitrary: fcRuns(10) }
  );

  it.effect("preserves SQL schema encoded snapshots", () =>
    Effect.gen(function* () {
      const info = TestDatabaseInfoShape.make({
        connectionUri: O.some("postgres://user:pass@localhost:5432/test_db"),
        containerId: O.some("container-1"),
        database: O.some("test_db"),
        databasePath: O.none(),
        driver: "pg-external",
        host: O.some("localhost"),
        port: O.some(5432),
        schema: O.some("beep_test_schema"),
        tempDir: O.none(),
        username: O.some("user"),
      });
      const pgliteConfig = PgliteTestcontainersTestDriverConfig.make({
        database: "postgres",
        internalPort: 5432,
        maxConnections: 1,
        password: "secret",
        startupTimeoutMs: 60_000,
        username: "postgres",
      });
      const pgExternalConfig = PgExternalTestDriverConfig.make({
        connectTimeoutMs: 5_000,
        connectionUri: "postgres://user:pass@localhost:5432/test_db",
        isolation: "schema",
        maxConnections: 1,
        schemaPrefix: "beep_test",
        ssl: false,
      });
      const harnessError = SqlTestHarnessError.make({
        cause: O.none(),
        driver: "pg-external",
        message: "setup failed",
        phase: "provision",
      });

      const encodedUnknownPgliteSqlTestLayerMode = yield* encodeUnknownPgliteSqlTestLayerMode("auto");
      expect(encodedUnknownPgliteSqlTestLayerMode).toBe("auto");
      const encodedUnknownPgExternalConnectionUri = yield* encodeUnknownPgExternalConnectionUri(
        pgExternalConfig.connectionUri
      );
      expect(encodedUnknownPgExternalConnectionUri).toBe("postgres://user:pass@localhost:5432/test_db");
      const encodedUnknownTestDatabaseInfoShape = yield* encodeUnknownTestDatabaseInfoShape(info);
      deepStrictEqual(encodedUnknownTestDatabaseInfoShape, {
        connectionUri: O.some("postgres://user:pass@localhost:5432/test_db"),
        containerId: O.some("container-1"),
        database: O.some("test_db"),
        databasePath: O.none(),
        driver: "pg-external",
        host: O.some("localhost"),
        port: O.some(5432),
        schema: O.some("beep_test_schema"),
        tempDir: O.none(),
        username: O.some("user"),
      });
      const encodedUnknownPgliteTestcontainersTestDriverConfig =
        yield* encodeUnknownPgliteTestcontainersTestDriverConfig(pgliteConfig);
      expect(encodedUnknownPgliteTestcontainersTestDriverConfig).toEqual({
        database: "postgres",
        internalPort: 5432,
        maxConnections: 1,
        password: "secret",
        startupTimeoutMs: 60_000,
        username: "postgres",
      });
      const encodedUnknownPgExternalTestDriverConfig = yield* encodeUnknownPgExternalTestDriverConfig(pgExternalConfig);
      expect(encodedUnknownPgExternalTestDriverConfig).toEqual({
        connectTimeoutMs: 5_000,
        connectionUri: "postgres://user:pass@localhost:5432/test_db",
        isolation: "schema",
        maxConnections: 1,
        schemaPrefix: "beep_test",
        ssl: false,
      });
      const encodedUnknownSqlTestHarnessError = yield* encodeUnknownSqlTestHarnessError(harnessError);
      expect(encodedUnknownSqlTestHarnessError).toEqual({
        _tag: "SqlTestHarnessError",
        driver: "pg-external",
        message: "setup failed",
        phase: "provision",
      });
    })
  );

  const SqlTestHarnessErrorEncoded = S.TaggedStruct("SqlTestHarnessError", {
    driver: S.Literals(["bun-sqlite", "node-sqlite", "pglite-testcontainers", "pglite-inprocess", "pg-external"]),
    message: S.String,
    phase: S.Literals(["provision", "migrate", "seed", "teardown"]),
  });
  it.effect.prop(
    "round-trips SQL harness error encoded values",
    [Arbitrary.schema(SqlTestHarnessErrorEncoded)],
    ([encoded]) =>
      Effect.gen(function* () {
        const decoded = yield* decodeUnknownSqlTestHarnessError(encoded);
        expect(SqlTestHarnessError.is(decoded)).toBe(true);
        const encodedUnknownSqlTestHarnessError3 = yield* encodeUnknownSqlTestHarnessError(decoded);
        expect(encodedUnknownSqlTestHarnessError3).toEqual(encoded);
      }),
    { arbitrary: fcRuns(10) }
  );

  nodeRuntimeIt("selects PGLite integration gate branches from environment", () => {
    const environmentGate = makePgliteIntegrationGate();
    expect(environmentGate.shouldRunPgliteIntegration).toBe(true);

    const emptyGate = makePgliteIntegrationGate({ databaseDriver: undefined, databaseUrl: undefined });
    expect(O.isNone(emptyGate.sharedConnectionUri)).toBe(true);
    expect(emptyGate.shouldRunPgliteIntegration).toBe(true);
    expect(emptyGate.shouldUseTestcontainers).toBe(false);
    expect(emptyGate.makePgliteLayer()).toBeDefined();
    expect(emptyGate.makePgliteLayer({ migrate: Effect.void })).toBeDefined();
    expect(emptyGate.makePgliteLayer(undefined, { extensions: {} })).toBeDefined();
    expect(emptyGate.makePgliteLayer({ migrate: Effect.void }, { extensions: {} })).toBeDefined();

    const externalGate = makePgliteIntegrationGate({
      databaseDriver: undefined,
      databaseUrl: "postgres://user:pass@localhost:5432/db",
    });
    expect(O.isSome(externalGate.sharedConnectionUri)).toBe(true);
    expect(externalGate.makePgliteLayer()).toBeDefined();
    expect(externalGate.makePgliteLayer({ seed: Effect.void })).toBeDefined();

    const testcontainersGate = makePgliteIntegrationGate({
      databaseDriver: "pglite-testcontainers",
      databaseUrl: undefined,
    });
    expect(testcontainersGate.shouldUseTestcontainers).toBe(true);
    expect(testcontainersGate.makePgliteLayer()).toBeDefined();
    expect(testcontainersGate.makePgliteLayer({ migrate: Effect.void })).toBeDefined();
  });

  nodeRuntimeEffectIt(
    "validates selected PGLite layer configs before provisioning",
    Effect.fnUntraced(function* () {
      const externalExit = yield* makePgliteSqlTestLayer({
        external: { connectionUri: "not a postgres url" },
        mode: "external",
      }).pipe(Layer.build, Effect.scoped, Effect.exit);
      const testcontainersExit = yield* makePgliteSqlTestLayer({
        mode: "testcontainers",
        testcontainers: { internalPort: 0 },
      }).pipe(Layer.build, Effect.scoped, Effect.exit);

      expect(Exit.isFailure(externalExit)).toBe(true);
      if (Exit.isFailure(externalExit)) {
        const failure = Cause.squash(externalExit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pg-external");
          expect(failure.phase).toBe("provision");
        }
      }

      expect(Exit.isFailure(testcontainersExit)).toBe(true);
      if (Exit.isFailure(testcontainersExit)) {
        const failure = Cause.squash(testcontainersExit.cause);

        expect(failure).toBeInstanceOf(SqlTestHarnessError);
        if (SqlTestHarnessError.is(failure)) {
          expect(failure.driver).toBe("pglite-testcontainers");
          expect(failure.phase).toBe("provision");
        }
      }
    })
  );
});
