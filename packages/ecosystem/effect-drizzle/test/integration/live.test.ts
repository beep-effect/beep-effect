/** Live PostgreSQL execution proofs for @beep/effect-drizzle round four. */

import { makeNativeRepository, VersionConflictError } from "@beep/effect-drizzle";
import { PgliteClient, PgliteTestLayer } from "@beep/pglite";
import { it } from "@beep/test-runner";
import { layer as makePgliteLayer } from "@effect/sql-pglite/PgliteClient";
import { expect } from "@effect/vitest";
import { assertFalse, assertNone, assertTrue } from "@effect/vitest/utils";
import { PGlite, types } from "@electric-sql/pglite";
import { pushSchema } from "drizzle-kit/api-postgres";
import { drizzle } from "drizzle-orm/pglite";
import { filter, findFirst, isReadonlyArrayNonEmpty, join, map as mapArray, some as someArray } from "effect/Array";
import * as Cause from "effect/Cause";
import { Service } from "effect/Context";
import { formatIso } from "effect/DateTime";
import { die, exit, flip, fn, fnUntraced, forEach, gen, map, option, tryPromise, withSpan } from "effect/Effect";
import { hasDies, hasFails, hasInterrupts, isFailure, isSuccess } from "effect/Exit";
import { identity } from "effect/Function";
import { effect as effectLayer, merge, provideMerge, unwrap } from "effect/Layer";
import { getOrThrow, getOrUndefined, none, some } from "effect/Option";
import { hasProperty, isFunction } from "effect/Predicate";
import * as S from "effect/Schema";
import {
  Array as ArraySchema,
  decodeUnknownEffect,
  Finite,
  is,
  NullOr,
  String as StringSchema,
  Struct as StructSchema,
  TaggedError,
  Unknown,
  Void,
} from "effect/Schema";
import { makeEffect } from "effect/SchemaParser";
import { camelCase, includes, snakeCase } from "effect/String";
import { SqlClient } from "effect/sql/SqlClient";
import { isSqlError } from "effect/sql/SqlError";
import { findAll } from "effect/sql/SqlSchema";
import {
  ArrayRecord,
  effectDrizzleSchema,
  Organization,
  User,
  userOptimisticRepository,
  userRepository,
} from "../fixtures.ts";

class LiveTestOperationError extends S.TaggedError<LiveTestOperationError, { readonly brand: unique symbol }>()(
  "LiveTestOperationError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "A failed external operation in live.test.ts." }
) {}

const RelationId = StructSchema({ id: Finite }).annotate({
  identifier: "@beep/effect-drizzle/test/RelationId",
  description: "Minimal related-row shape asserted by the @beep/effect-drizzle live suite.",
});
const CodeRow = StructSchema({ code: StringSchema });
const UserRelationRows = ArraySchema(
  StructSchema({
    id: Finite,
    org: RelationId,
    organizationsThroughMembership: ArraySchema(RelationId),
  })
).annotate({
  identifier: "@beep/effect-drizzle/test/UserRelationRows",
  description: "User relation rows decoded from live RQBv2 queries.",
});
const OrganizationRelationRows = ArraySchema(
  StructSchema({
    id: Finite,
    parentOrg: NullOr(RelationId),
    childOrgs: ArraySchema(RelationId),
    users: ArraySchema(RelationId),
    usersThroughMembership: ArraySchema(RelationId),
  })
).annotate({
  identifier: "@beep/effect-drizzle/test/OrganizationRelationRows",
  description: "Organization relation rows decoded from live RQBv2 queries.",
});

const invokeFindMany = (query: unknown, config: unknown): Promise<unknown> => {
  if (hasProperty(query, "findMany") && isFunction(query.findMany)) {
    return Reflect.apply(query.findMany, query, [config]);
  }
  return Promise.reject(new Error("RQBv2 findMany is unavailable"));
};

const seedRelationGraph = fn("seedRelationGraph")(function* () {
  const organizations = yield* organizationRepository;
  const users = yield* userOptimisticRepository;
  const rootRequest = yield* makeEffect(Organization.insert)({
    parentOrgId: null,
    slug: "round-five-root",
    name: "Round Five Root",
    code: "R5-ROOT",
  });
  const root = yield* organizations.insert(rootRequest);
  const childRequest = yield* makeEffect(Organization.insert)({
    parentOrgId: root.id,
    slug: "round-five-child",
    name: "Round Five Child",
    code: "R5-CHILD",
  });
  const child = yield* organizations.insert(childRequest);
  const directRequest = yield* makeEffect(User.insert)({
    orgId: root.id,
    email: "round-five-direct@example.com",
    name: "Round Five Direct",
    bio: null,
    nickname: none(),
    settings: { theme: "direct" },
    active: true,
    status: "active",
  });
  const direct = yield* users.insert(directRequest);
  const memberRequest = yield* makeEffect(User.insert)({
    orgId: child.id,
    email: "round-five-member@example.com",
    name: "Round Five Member",
    bio: null,
    nickname: none(),
    settings: { theme: "member" },
    active: true,
    status: "draft",
  });
  const member = yield* users.insert(memberRequest);
  const sql = yield* SqlClient;
  yield* sql`
          insert into membership (organization_id, user_id, role)
          values (${root.id}, ${member.id}, ${"member"})
        `;
  return { root, child, direct, member };
});

const queryRelationRows = fn("queryRelationRows")(function* () {
  const client = yield* PgliteClient;
  if (!(client.pglite instanceof PGlite)) {
    throw new Error("PgliteTestLayer did not expose a concrete PGlite client");
  }
  const db = drizzle({
    client: client.pglite,
    relations: effectDrizzleSchema.relations,
  });
  const usersUnknown = yield* tryPromise({
    try: () =>
      invokeFindMany(db.query.user, {
        with: {
          org: true,
          organizationsThroughMembership: true,
        },
      }),
    catch: (cause) => LiveTestOperationError.make({ cause }),
  });
  const organizationsUnknown = yield* tryPromise({
    try: () =>
      invokeFindMany(db.query.organization, {
        with: {
          parentOrg: true,
          childOrgs: true,
          users: true,
          usersThroughMembership: true,
        },
      }),
    catch: (cause) => LiveTestOperationError.make({ cause }),
  });
  const users = yield* decodeUnknownEffect(UserRelationRows)(usersUnknown);
  const organizations = yield* decodeUnknownEffect(OrganizationRelationRows)(organizationsUnknown);
  return { users, organizations };
});

const drizzleExports = effectDrizzleSchema.drizzleSchema;

class PgliteHarness extends Service<
  PgliteHarness,
  {
    readonly migrationStatements: ReadonlyArray<string>;
    readonly noOpStatements: ReadonlyArray<string>;
  }
>()("@beep/effect-drizzle/test/integration/live.test/PgliteHarness") {}

class PgliteHarnessError extends TaggedError<PgliteHarnessError, { readonly brand: unique symbol }>(
  "@beep/effect-drizzle/test/PgliteHarnessError"
)("PgliteHarnessError", { message: StringSchema, cause: Unknown }) {}

const tryHarness = <A>(phase: string, try_: () => PromiseLike<A>) =>
  tryPromise({
    try: try_,
    catch: (cause) => PgliteHarnessError.make({ message: `PGlite harness ${phase} failed`, cause }),
  }).pipe(withSpan(`EffectDrizzle.pglite.${phase}`));

const isVersionConflict = is(VersionConflictError);

const organizationRepository = makeNativeRepository(Organization, {
  spanPrefix: "Organization",
  idColumn: "id",
});

const arrayRecordRepository = makeNativeRepository(ArrayRecord, {
  spanPrefix: "ArrayRecord",
  idColumn: "id",
});

const createOrganization = fn("EffectDrizzleLiveTest.createOrganization")(function* (suffix: string) {
  const repository = yield* organizationRepository;
  const request = yield* makeEffect(Organization.insert)({
    parentOrgId: null,
    slug: `round-four-${suffix}`,
    name: `Round Four ${suffix}`,
    code: `R4-${suffix}`,
  });
  return yield* repository.insert(request);
});

const PgliteHarnessState = effectLayer(
  PgliteHarness,
  gen(function* () {
    const client = yield* PgliteClient;
    if (!(client.pglite instanceof PGlite)) {
      return yield* die("PgliteTestLayer did not expose a concrete PGlite client");
    }
    client.pglite.parsers[types.TIMESTAMP] = identity;
    client.pglite.parsers[types.TIMESTAMPTZ] = identity;
    const db = drizzle({ client: client.pglite });
    const migration = yield* tryHarness("generate", () => pushSchema(drizzleExports, db));
    yield* tryHarness("apply", () => migration.apply());
    const noOp = yield* tryHarness("regenerate", () => pushSchema(drizzleExports, db));
    return PgliteHarness.of({
      migrationStatements: migration.sqlStatements,
      noOpStatements: noOp.sqlStatements,
    });
  })
);

const RepositoryClientLayer = unwrap(
  map(PgliteClient, (client) =>
    makePgliteLayer({
      liveClient: client.pglite,
      transformQueryNames: snakeCase,
      transformResultNames: camelCase,
    })
  )
);

const PgliteHarnessLayer = merge(PgliteHarnessState, RepositoryClientLayer).pipe(provideMerge(PgliteTestLayer));

it.layer(PgliteHarnessLayer, { timeout: 90_000 })("@beep/effect-drizzle live PGlite gauntlet", (it) => {
  it.effect(
    "applies drizzle-kit DDL from the @beep/effect-drizzle projection and regenerates to no-op",
    fnUntraced(function* () {
      const { migrationStatements, noOpStatements } = yield* PgliteHarness;
      expect(isReadonlyArrayNonEmpty(migrationStatements)).toBe(true);
      expect(someArray(migrationStatements, (statement) => includes('CREATE TABLE "user"')(statement))).toBe(true);
      expect(someArray(migrationStatements, (statement) => includes("record_status")(statement))).toBe(true);
      expect(someArray(migrationStatements, (statement) => includes("deduped_status")(statement))).toBe(true);
      expect(
        someArray(migrationStatements, (statement) => includes('CREATE TABLE "enum_export_collision"')(statement))
      ).toBe(true);
      expect(someArray(migrationStatements, (statement) => includes('"labels" text[]')(statement))).toBe(true);
      expect(someArray(migrationStatements, (statement) => includes('"matrix" text[][]')(statement))).toBe(true);
      expect(noOpStatements).toEqual([]);
    })
  );

  it.effect(
    "keeps deeper PostgreSQL expression restrictions database-checked",
    fnUntraced(function* () {
      const client = yield* PgliteClient;
      yield* flip(
        tryPromise({
          try: () =>
            client.pglite.query(`
              create table wave_e_generated_volatile (
                value double precision generated always as (random()) stored
              )
            `),
          catch: (cause) => LiveTestOperationError.make({ cause }),
        })
      );
      yield* flip(
        tryPromise({
          try: () =>
            client.pglite.query(`
              create table wave_e_generated_chain (
                source integer,
                first_value integer generated always as (source + 1) stored,
                second_value integer generated always as (first_value + 1) stored
              )
            `),
          catch: (cause) => LiveTestOperationError.make({ cause }),
        })
      );
      yield* flip(
        tryPromise({
          try: () =>
            client.pglite.query(`
              create table wave_e_check_subquery (
                value integer check (value > (select 0))
              )
            `),
          catch: (cause) => LiveTestOperationError.make({ cause }),
        })
      );
      yield* tryPromise({
        try: () => client.pglite.query("create table wave_e_partial_index (value integer)"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* flip(
        tryPromise({
          try: () =>
            client.pglite.query(`
          create index wave_e_partial_index_volatile
          on wave_e_partial_index (value)
          where random() > 0.5
            `),
          catch: (cause) => LiveTestOperationError.make({ cause }),
        })
      );
      yield* tryPromise({
        try: () => client.pglite.query("drop table wave_e_partial_index"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
    })
  );

  it.effect(
    "mirrors PostgreSQL value, default, action, and structural boundaries",
    fnUntraced(function* () {
      const client = yield* PgliteClient;
      const rejected = (statement: string) =>
        flip(
          tryPromise({
            try: () => client.pglite.query(statement),
            catch: (cause) => LiveTestOperationError.make({ cause }),
          })
        );

      yield* rejected("create table wave_e_varchar_bound (value varchar(10485761))");
      yield* rejected("create table wave_e_numeric_bound (value numeric(1001))");
      yield* rejected("create table wave_e_invalid_default (value real default Infinity)");
      yield* rejected(
        `create table wave_e_duplicate_composite (
            a integer,
            b integer,
            constraint wave_e_duplicate_composite_pk primary key (a, a)
          )`
      );
      yield* rejected(
        `create table wave_e_two_primary_keys (
            a integer primary key,
            b integer primary key
          )`
      );
      yield* rejected(
        `create table wave_e_too_many_index_columns (
            ${join(
              Array.from({ length: 33 }, (_, index) => `c${index} integer`),
              ", "
            )},
            unique (${join(
              Array.from({ length: 33 }, (_, index) => `c${index}`),
              ", "
            )})
          )`
      );
      yield* rejected(
        `create table wave_e_too_many_table_columns (
            ${join(
              Array.from({ length: 1_601 }, (_, index) => `c${index} integer`),
              ", "
            )}
          )`
      );

      yield* tryPromise({
        try: () =>
          client.pglite.query(`
            create table wave_e_value_domains (
              small_value smallint,
              integer_value integer,
              uuid_value uuid,
              numeric_value numeric,
              matrix text[][]
            )
          `),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* rejected("insert into wave_e_value_domains (small_value) values (32768)");
      yield* rejected("insert into wave_e_value_domains (integer_value) values (2147483648)");
      yield* rejected("insert into wave_e_value_domains (uuid_value) values ('not-a-uuid')");
      yield* rejected("insert into wave_e_value_domains (numeric_value) values ('not-a-number')");
      yield* rejected("insert into wave_e_value_domains (matrix) values (array[array['a'], array['b', 'c']])");

      yield* tryPromise({
        try: () => client.pglite.query("create table wave_e_action_parent (id integer primary key)"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* tryPromise({
        try: () =>
          client.pglite.query(`
            create table wave_e_action_child (
              id integer primary key,
              parent_id integer references wave_e_action_parent(id) on delete set null
            )
          `),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* tryPromise({
        try: () => client.pglite.query("insert into wave_e_action_parent values (1)"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* tryPromise({
        try: () => client.pglite.query("insert into wave_e_action_child values (1, 1)"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      yield* tryPromise({
        try: () => client.pglite.query("delete from wave_e_action_parent where id = 1"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      const actionRows = yield* tryPromise({
        try: () =>
          client.pglite.query<{ readonly parent_id: number | null }>("select parent_id from wave_e_action_child"),
        catch: (cause) => LiveTestOperationError.make({ cause }),
      });
      expect(actionRows.rows[0]?.parent_id).toBeNull();
    })
  );

  it.effect(
    "keeps char values faithful and enforces unique-column foreign keys",
    fnUntraced(function* () {
      const sql = yield* SqlClient;
      yield* sql`
          insert into enum_export_collision (status, code)
          values (${"draft"}, ${"ABCD"})
        `;
      const exact = yield* findAll({
        Request: Void,
        Result: CodeRow,
        execute: () => sql`
          select code from enum_export_collision
        `,
      })();
      const padded = yield* findAll({
        Request: Void,
        Result: CodeRow,
        execute: () => sql`
          select cast(${"x"} as char(4)) as code
        `,
      })();
      yield* sql`insert into unique_target (id) values (${41})`;
      yield* sql`insert into unique_source (target_id) values (${41})`;
      const rejected = yield* flip(sql`insert into unique_source (target_id) values (${42})`);
      expect(exact[0]?.code).toBe("ABCD");
      expect(padded[0]?.code).toBe("x   ");
      expect(rejected.pipe(isSqlError)).toBe(true);
    })
  );

  it.effect(
    "round-trips one- and two-dimensional arrays through the model repository",
    fnUntraced(function* () {
      const repository = yield* arrayRecordRepository;
      const request = yield* makeEffect(ArrayRecord.insert)({
        labels: ["round-five", "array"],
        matrix: [
          ["a", "b"],
          ["c", "d"],
        ],
      });
      const inserted = yield* repository.insert(request);
      const selected = yield* repository.findById(inserted.id);
      yield* repository.delete(inserted.id);
      expect(selected.labels).toEqual(["round-five", "array"]);
      expect(selected.matrix).toEqual([
        ["a", "b"],
        ["c", "d"],
      ]);
    })
  );

  it.effect(
    "executes the installed SqlModel repository and Option codec",
    fnUntraced(function* () {
      const organization = yield* createOrganization("native");
      const repository = yield* userRepository;
      const insert = yield* makeEffect(User.insert)({
        orgId: organization.id,
        email: "round-four-native@example.com",
        name: "Native Repository",
        bio: null,
        nickname: none(),
        settings: { theme: "dark" },
        active: true,
        status: "draft",
      });
      const inserted = yield* repository.insert(insert);
      const found = yield* repository.findById(inserted.id);
      const update = yield* makeEffect(User.update)({
        id: inserted.id,
        rowVersion: inserted.rowVersion,
        name: "Native Repository Updated",
        nickname: some("round-four"),
      });
      const updated = yield* repository.update(update);
      yield* repository.delete(inserted.id);
      const missing = yield* option(repository.findById(inserted.id));
      expect(inserted.id).toBeGreaterThan(0);
      expect(formatIso(inserted.createdAt)).toBe(formatIso(insert.createdAt));
      expect(formatIso(inserted.updatedAt)).toBe(formatIso(insert.updatedAt));
      expect(found.id).toBe(inserted.id);
      assertNone(inserted.nickname);
      expect(updated.id).toBe(inserted.id);
      expect(updated.name).toBe("Native Repository Updated");
      expect(updated.nickname.pipe(getOrUndefined)).toBe("round-four");
      expect(formatIso(updated.updatedAt)).toBe(formatIso(update.updatedAt));
      assertNone(missing);
    })
  );

  it.effect(
    "increments versions and rejects stale concurrent writers",
    fnUntraced(function* () {
      const organization = yield* createOrganization("optimistic");
      const repository = yield* userOptimisticRepository;
      const insert = yield* makeEffect(User.insert)({
        orgId: organization.id,
        email: "round-four-optimistic@example.com",
        name: "Optimistic Snapshot",
        bio: null,
        nickname: none(),
        settings: { theme: "light" },
        active: true,
        status: "active",
      });
      const snapshot = yield* repository.insert(insert);
      const firstRequest = yield* makeEffect(User.update)({
        id: snapshot.id,
        rowVersion: snapshot.rowVersion,
        name: "First Writer",
      });
      const secondRequest = yield* makeEffect(User.update)({
        id: snapshot.id,
        rowVersion: snapshot.rowVersion,
        name: "Second Writer",
      });
      const winner = yield* repository.update(firstRequest);
      const conflict = yield* flip(repository.update(secondRequest));
      const current = yield* repository.findById(snapshot.id);
      yield* repository.delete(snapshot.id);
      expect(snapshot.rowVersion).toBe(1);
      expect(winner.rowVersion).toBe(2);
      expect(winner.name).toBe("First Writer");
      expect(formatIso(winner.updatedAt)).toBe(formatIso(firstRequest.updatedAt));
      expect(current.rowVersion).toBe(2);
      expect(current.name).toBe("First Writer");
      if (!isVersionConflict(conflict)) {
        throw new Error("stale update did not return VersionConflictError");
      }
      expect(conflict.table).toBe("user");
      expect(conflict.id).toBe(snapshot.id);
      expect(conflict.expectedVersion).toBe(1);
    })
  );

  it.effect(
    "lets exactly one concurrent optimistic writer persist its result",
    fnUntraced(function* () {
      const organization = yield* createOrganization("optimistic-contention");
      const repository = yield* userOptimisticRepository;
      const insert = yield* makeEffect(User.insert)({
        orgId: organization.id,
        email: "round-four-contention@example.com",
        name: "Concurrent Snapshot",
        bio: null,
        nickname: none(),
        settings: { theme: "light" },
        active: true,
        status: "active",
      });
      const snapshot = yield* repository.insert(insert);
      const requests = yield* forEach(
        ["Concurrent A", "Concurrent B"],
        (name) => makeEffect(User.update)({ id: snapshot.id, rowVersion: snapshot.rowVersion, name }),
        { concurrency: 1 }
      );
      const results = yield* forEach(requests, (request) => exit(repository.update(request)), { concurrency: 2 });
      expect(filter(results, isSuccess)).toHaveLength(1);
      const winner = getOrThrow(findFirst(results, isSuccess));
      const loser = getOrThrow(findFirst(results, isFailure));
      loser.pipe(hasFails, assertTrue);
      loser.pipe(hasDies, assertFalse);
      loser.pipe(hasInterrupts, assertFalse);
      const conflict = loser.cause.pipe(Cause.findErrorOption, getOrThrow);
      if (!isVersionConflict(conflict)) {
        throw new Error("concurrent loser did not return VersionConflictError");
      }
      expect(conflict.table).toBe(User.sql.tableName);
      expect(conflict.id).toBe(snapshot.id);
      expect(conflict.expectedVersion).toBe(snapshot.rowVersion);
      const persisted = yield* repository.findById(snapshot.id);
      yield* repository.delete(snapshot.id);
      expect(persisted).toEqual(winner.value);
      expect(persisted.rowVersion).toBe(snapshot.rowVersion + 1);
    })
  );

  it.effect(
    "round-trips valid enums and surfaces invalid values as SqlError",
    fnUntraced(function* () {
      const organization = yield* createOrganization("enum");
      const repository = yield* userOptimisticRepository;
      const insert = yield* makeEffect(User.insert)({
        orgId: organization.id,
        email: "round-four-enum@example.com",
        name: "Enum Proof",
        bio: null,
        nickname: none(),
        settings: { theme: "dark" },
        active: true,
        status: "draft",
      });
      const valid = yield* repository.insert(insert);
      const sql = yield* SqlClient;
      const invalid = yield* flip(
        sql`
            update ${sql(User.sql.tableName)}
            set ${sql("status")} = ${"not-a-record-status"}
            where ${sql("id")} = ${valid.id}
          `
      );
      yield* repository.delete(valid.id);
      expect(valid.status).toBe("draft");
      expect(invalid.pipe(isSqlError)).toBe(true);
    })
  );

  it.effect(
    "queries forward, reverse, self, and junction relations through RQBv2",
    fnUntraced(function* () {
      const seeded = yield* seedRelationGraph();

      const queried = yield* queryRelationRows();

      const direct = getOrThrow(findFirst(queried.users, (row) => row.id === seeded.direct.id));
      const member = getOrThrow(findFirst(queried.users, (row) => row.id === seeded.member.id));
      const root = getOrThrow(findFirst(queried.organizations, (row) => row.id === seeded.root.id));
      const child = getOrThrow(findFirst(queried.organizations, (row) => row.id === seeded.child.id));
      expect(direct.org.id).toBe(seeded.root.id);
      expect(child.parentOrg?.id).toBe(seeded.root.id);
      expect(mapArray(root.childOrgs, (row) => row.id)).toContain(seeded.child.id);
      expect(mapArray(root.users, (row) => row.id)).toContain(seeded.direct.id);
      expect(mapArray(root.usersThroughMembership, (row) => row.id)).toContain(seeded.member.id);
      expect(mapArray(member.organizationsThroughMembership, (row) => row.id)).toContain(seeded.root.id);
    })
  );
});
