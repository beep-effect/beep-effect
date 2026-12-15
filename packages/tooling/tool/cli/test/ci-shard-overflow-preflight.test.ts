import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo, RepoRef } from "@beep/github/Repo";
import {
  ciShardOverflowPreflightCommand,
  decideShardOverflowPreflight,
  readShardOverflowPreflightFacts,
  SHARD_OVERFLOW_RUNNER_GROUP,
  SHARD_OVERFLOW_RUNNER_LABEL,
  ShardOverflowPreflightFacts,
  ShardOverflowPreflightProblem,
  ShardOverflowRepositoryHook,
  ShardOverflowRunnerGroup,
  shardOverflowAllowedRepositories,
  shardOverflowAllowedWorkflow,
  shardOverflowAllowedWorkflows,
  shardOverflowPartner,
} from "@beep/repo-cli/commands/Ci";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Stdio from "effect/Stdio";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";
import { githubFetch, reply } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { GithubFetchCall } from "./support/GithubFetch.ts";

const REPOSITORY = "beep-effect/beep-effect";
// The new fleet serves both pools from one Lambda function URL; the Pulumi fleet
// keeps its own API Gateway controller webhook until it is destroyed.
const ENDPOINT = "https://fixturefleetwebhook.lambda-url.us-east-1.on.aws/";
const LIVE_ENDPOINT = "https://heavy.execute-api.us-east-1.amazonaws.com/webhook";
const ALLOWED = shardOverflowAllowedWorkflow(REPOSITORY);
const PARTNER = "beep-effect/inventory-import";
// The named sets the group must admit: this repository's shard-overflow.yml and the partner's fleet workflows.
const WORKFLOWS = shardOverflowAllowedWorkflows(REPOSITORY);
const REPOSITORIES = shardOverflowAllowedRepositories(REPOSITORY);
const PARTNER_CI = `${PARTNER}/.github/workflows/fleet-ci.yml@refs/heads/main`;
const without = (entries: ReadonlyArray<string>, dropped: string) => A.filter(entries, (entry) => entry !== dropped);
// A webhook secret as GitHub would redact it, plus a fixture value no output may echo.
const HOOK_SECRET = "fixture-hook-secret-never-printed";

const group = (values: Partial<ShardOverflowRunnerGroup> = {}) =>
  ShardOverflowRunnerGroup.make({
    id: 7,
    name: SHARD_OVERFLOW_RUNNER_GROUP,
    visibility: "selected",
    allows_public_repositories: true,
    restricted_to_workflows: true,
    selected_workflows: WORKFLOWS,
    ...values,
  });
const hook = (values: Partial<ShardOverflowRepositoryHook> = {}) =>
  ShardOverflowRepositoryHook.make({ active: true, events: ["workflow_job"], url: ENDPOINT, ...values });
const facts = (values: Partial<ShardOverflowPreflightFacts> = {}) =>
  ShardOverflowPreflightFacts.make({
    repository: REPOSITORY,
    group: O.some(group()),
    repositories: REPOSITORIES,
    hooks: [hook({ url: LIVE_ENDPOINT }), hook()],
    webhookUrl: ENDPOINT,
    ...values,
  });
const withGroup = (values: Partial<ShardOverflowRunnerGroup>) => facts({ group: O.some(group(values)) });

describe("decideShardOverflowPreflight", () => {
  it("passes a group restricted to exactly the named workflows on main, for this repository and the partner", () => {
    expect(decideShardOverflowPreflight(facts())).toStrictEqual([]);
  });

  it("compares the named sets without regard to order or repeats", () => {
    expect(
      decideShardOverflowPreflight(
        facts({
          group: O.some(group({ selected_workflows: A.reverse([...WORKFLOWS, ALLOWED, PARTNER_CI]) })),
          repositories: [PARTNER, REPOSITORY, PARTNER],
        })
      )
    ).toStrictEqual([]);
  });

  it("refuses a missing group", () => {
    expect(decideShardOverflowPreflight(facts({ group: O.none(), repositories: [] }))).toStrictEqual(["missing-group"]);
  });

  it("refuses an unrestricted group, which a fork's own workflow could reach", () => {
    expect(
      decideShardOverflowPreflight(withGroup({ restricted_to_workflows: false, selected_workflows: [] }))
    ).toStrictEqual(["workflows-unrestricted"]);
    // GitHub keeps the old list when the restriction is switched off; the list proves nothing then.
    expect(decideShardOverflowPreflight(withGroup({ restricted_to_workflows: false }))).toStrictEqual([
      "workflows-unrestricted",
    ]);
  });

  it("refuses the wrong workflow, the wrong ref, a short ref and any extra entry", () => {
    const partnerOnly = shardOverflowPartner.workflows;
    for (const selected of [
      [`${REPOSITORY}/.github/workflows/heavy.yml@refs/heads/main`, ...partnerOnly],
      [`${REPOSITORY}/.github/workflows/check.yml@refs/heads/main`, ...partnerOnly],
      [`${REPOSITORY}/.github/workflows/shard-overflow.yml@refs/heads/feat/ci-shard-overflow-routing`, ...partnerOnly],
      [`${REPOSITORY}/.github/workflows/shard-overflow.yml@refs/pull/3256/merge`, ...partnerOnly],
      [`${REPOSITORY}/.github/workflows/shard-overflow.yml@main`, ...partnerOnly],
      [`someone/beep-effect/.github/workflows/shard-overflow.yml@refs/heads/main`, ...partnerOnly],
      [...WORKFLOWS, `${REPOSITORY}/.github/workflows/check.yml@refs/heads/main`],
      [...without(WORKFLOWS, PARTNER_CI), `${PARTNER}/.github/workflows/fleet-ci.yml@refs/heads/feat/x`],
      [ALLOWED],
      [ALLOWED, ALLOWED],
      [],
    ]) {
      expect(decideShardOverflowPreflight(withGroup({ selected_workflows: selected }))).toStrictEqual([
        "wrong-workflows",
      ]);
    }
  });

  it("refuses a group open to other repositories or closed to public ones", () => {
    expect(decideShardOverflowPreflight(withGroup({ visibility: "all" }))).toStrictEqual(["visibility-not-selected"]);
    expect(decideShardOverflowPreflight(withGroup({ visibility: "private" }))).toStrictEqual([
      "visibility-not-selected",
    ]);
    expect(decideShardOverflowPreflight(facts({ repositories: [...REPOSITORIES, "beep-effect/other"] }))).toStrictEqual(
      ["wrong-repositories"]
    );
    expect(decideShardOverflowPreflight(facts({ repositories: [] }))).toStrictEqual(["wrong-repositories"]);
    expect(decideShardOverflowPreflight(withGroup({ allows_public_repositories: false }))).toStrictEqual([
      "public-repositories-refused",
    ]);
  });

  it("refuses when no active workflow_job webhook delivers to the overflow endpoint", () => {
    // The live Pulumi fleet's webhook already delivers workflow_job to its own controller.
    for (const hooks of [
      [],
      [hook({ url: LIVE_ENDPOINT })],
      [hook({ active: false })],
      [hook({ events: ["push", "pull_request"] })],
    ]) {
      expect(decideShardOverflowPreflight(facts({ hooks }))).toStrictEqual(["missing-webhook"]);
    }
  });

  it("refuses the Pulumi pool's API Gateway URL even when a live hook delivers to it", () => {
    // During the overlap that hook exists and is active, so an operator passing the old URL must not pass.
    expect(
      decideShardOverflowPreflight(facts({ webhookUrl: LIVE_ENDPOINT, hooks: [hook({ url: LIVE_ENDPOINT })] }))
    ).toStrictEqual(["missing-webhook"]);
  });

  it("matches the fleet's function URL with or without its trailing slash", () => {
    const bare = Str.replace(/\/$/u, "")(ENDPOINT);
    expect(bare).not.toBe(ENDPOINT);
    expect(decideShardOverflowPreflight(facts({ hooks: [hook({ url: bare })] }))).toStrictEqual([]);
    expect(decideShardOverflowPreflight(facts({ webhookUrl: bare }))).toStrictEqual([]);
    // Only the one trailing slash is dropped; another path is another endpoint.
    expect(decideShardOverflowPreflight(facts({ hooks: [hook({ url: `${ENDPOINT}webhook` })] }))).toStrictEqual([
      "missing-webhook",
    ]);
  });

  it("reports every problem of a group created with GitHub's defaults", () => {
    expect(
      decideShardOverflowPreflight(
        facts({
          group: O.some(
            group({
              visibility: "all",
              allows_public_repositories: false,
              restricted_to_workflows: false,
              selected_workflows: [],
            })
          ),
          repositories: [],
          hooks: [],
        })
      )
    ).toStrictEqual([
      "workflows-unrestricted",
      "visibility-not-selected",
      "public-repositories-refused",
      "missing-webhook",
    ]);
  });

  it("refuses a group missing one partner workflow", () => {
    for (const missing of shardOverflowPartner.workflows) {
      expect(
        decideShardOverflowPreflight(withGroup({ selected_workflows: without(WORKFLOWS, missing) }))
      ).toStrictEqual(["wrong-workflows"]);
    }
  });

  it("refuses a group admitting one workflow more than the named set", () => {
    expect(
      decideShardOverflowPreflight(
        withGroup({ selected_workflows: [...WORKFLOWS, `${PARTNER}/.github/workflows/deploy.yml@refs/heads/main`] })
      )
    ).toStrictEqual(["wrong-workflows"]);
  });

  it("refuses a group missing the partner repository", () => {
    expect(decideShardOverflowPreflight(facts({ repositories: [REPOSITORY] }))).toStrictEqual(["wrong-repositories"]);
    expect(decideShardOverflowPreflight(facts({ repositories: [PARTNER] }))).toStrictEqual(["wrong-repositories"]);
  });

  it("refuses a group admitting one repository more than the named set", () => {
    expect(
      decideShardOverflowPreflight(facts({ repositories: [...REPOSITORIES, "beep-effect/inventory-import-fork"] }))
    ).toStrictEqual(["wrong-repositories"]);
  });

  it("names shard-overflow.yml and the partner's seven fleet workflows, all at refs/heads/main", () => {
    expect(ALLOWED).toBe("beep-effect/beep-effect/.github/workflows/shard-overflow.yml@refs/heads/main");
    expect(shardOverflowPartner.repository).toBe(PARTNER);
    expect(REPOSITORIES).toStrictEqual([REPOSITORY, PARTNER]);
    expect(WORKFLOWS).toStrictEqual([
      ALLOWED,
      "beep-effect/inventory-import/.github/workflows/fleet-auth-integration.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-ci.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-deploy.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-fallow.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-hold.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-proofs-nightly.yml@refs/heads/main",
      "beep-effect/inventory-import/.github/workflows/fleet-reference.yml@refs/heads/main",
    ]);
  });
});

// The REST shapes as GitHub returns them, extra fields included.
const groupRest = (values: Record<string, unknown> = {}) => ({
  id: 7,
  name: SHARD_OVERFLOW_RUNNER_GROUP,
  visibility: "selected",
  default: false,
  inherited: false,
  allows_public_repositories: true,
  restricted_to_workflows: true,
  selected_workflows: WORKFLOWS,
  workflow_restrictions_read_only: false,
  runners_url: "https://api.github.com/orgs/beep-effect/actions/runner-groups/7/runners",
  ...values,
});
const defaultGroupRest = {
  id: 1,
  name: "Default",
  visibility: "all",
  default: true,
  allows_public_repositories: false,
  restricted_to_workflows: false,
  selected_workflows: [],
};
const groupsRest = (groups: ReadonlyArray<unknown>) => ({ total_count: A.length(groups), runner_groups: groups });
const repositoriesRest = (names: ReadonlyArray<string>) => ({
  total_count: A.length(names),
  repositories: A.map(names, (full_name) => ({ id: 1, full_name, private: false })),
});
const hookRest = (url: string, events: ReadonlyArray<string> = ["workflow_job"]) => ({
  id: 1,
  type: "Repository",
  name: "web",
  active: true,
  events,
  config: { content_type: "json", insecure_ssl: "0", secret: HOOK_SECRET, url },
});

const GROUPS_PATH = "/orgs/beep-effect/actions/runner-groups";
const REPOSITORIES_PATH = "/orgs/beep-effect/actions/runner-groups/7/repositories";
const HOOKS_PATH = "/repos/beep-effect/beep-effect/hooks";
type Routes = Readonly<Record<string, unknown>>;
const respond = (routes: Routes) => (call: GithubFetchCall) =>
  call.url.pathname in routes ? routes[call.url.pathname] : reply(404)({ message: `unscripted ${call.url.pathname}` });
const correctRoutes: Routes = {
  [GROUPS_PATH]: groupsRest([defaultGroupRest, groupRest()]),
  [REPOSITORIES_PATH]: repositoriesRest(REPOSITORIES),
  [HOOKS_PATH]: [hookRest(LIVE_ENDPOINT), hookRest(ENDPOINT)],
};

const withApi =
  (routes: Routes, seen: Array<string>) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const api = githubFetch(respond(routes));
      const github = yield* Layer.build(
        Layer.mergeAll(
          GitHubClient.layerFromToken({ token: Redacted.make("ghs_fixture"), retry: "off", fetch: api.fetch }),
          Repo.layer(RepoRef.make({ owner: "beep-effect", repo: "beep-effect" }))
        )
      );
      return yield* program.pipe(
        Effect.provideContext(github),
        Effect.provideService(GithubTransportFetch, O.some(api.fetch)),
        provideSpawner(
          ScriptedSpawner.make((command, args) =>
            A.join([command, ...args], " ") === "gh auth token"
              ? { stdout: "ghs_fixture\n" }
              : { exit: 1, stderr: "the preflight spawns only gh auth token" }
          )
        ),
        Effect.ensuring(
          Effect.sync(() => seen.push(...A.map(api.calls, (call) => `${call.method} ${call.url.pathname}`)))
        )
      );
    }).pipe(Effect.scoped);
const withEnv = Effect.provideService(
  ConfigProvider.ConfigProvider,
  ConfigProvider.fromUnknown({ GH_REPO: REPOSITORY })
);
const runCommand = Command.runWith(ciShardOverflowPreflightCommand, { version: "0.0.0" });
const printed = Effect.gen(function* () {
  const logs = yield* TestConsole.logLines;
  const errors = yield* TestConsole.errorLines;
  return A.join(A.map([...logs, ...errors], String), "\n");
});

// The command reads GitHub only, through the fake client above. Its file system answers the repository
// root search (`.git` exists in the starting directory) and refuses everything else; it reads no terminal
// input, and the console is the test console.
const CommandLayer = Layer.mergeAll(
  FileSystem.layerNoop({ exists: (file) => Effect.succeed(Str.endsWith("/.git")(file)) }),
  Path.layer,
  Stdio.layerTest({ stdinIsTerminal: Effect.succeed(false), stdoutIsTerminal: Effect.succeed(false) }),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: () => Effect.void,
    })
  ),
  TestConsole.layer
);

it.layer(CommandLayer, { timeout: "30 seconds" })("ci shard-overflow-preflight", (it) => {
  it.effect("reads the group, its repositories and the webhooks without decoding a secret", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const read = yield* readShardOverflowPreflightFacts(ENDPOINT).pipe(withApi(correctRoutes, seen));
      expect(seen).toStrictEqual([`GET ${GROUPS_PATH}`, `GET ${REPOSITORIES_PATH}`, `GET ${HOOKS_PATH}`]);
      expect(read.repository).toBe(REPOSITORY);
      assertSome(
        O.map(read.group, (found) => found.selected_workflows),
        WORKFLOWS
      );
      expect(read.repositories).toStrictEqual(REPOSITORIES);
      // Only the active flag, events and payload URL survive the decode; the secret never does.
      expect(read.hooks).toStrictEqual([hook({ url: LIVE_ENDPOINT }), hook()]);
      expect(decideShardOverflowPreflight(read)).toStrictEqual([]);
    })
  );

  it.effect("skips the repository read when the group is open to every repository", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const read = yield* readShardOverflowPreflightFacts(ENDPOINT).pipe(
        withApi({ ...correctRoutes, [GROUPS_PATH]: groupsRest([groupRest({ visibility: "all" })]) }, seen)
      );
      expect(seen).toStrictEqual([`GET ${GROUPS_PATH}`, `GET ${HOOKS_PATH}`]);
      expect(decideShardOverflowPreflight(read)).toStrictEqual(["visibility-not-selected"]);
    })
  );

  it.effect("finds the group by its own name, never by the pool's runner label", () =>
    Effect.gen(function* () {
      expect(SHARD_OVERFLOW_RUNNER_LABEL).not.toBe(SHARD_OVERFLOW_RUNNER_GROUP);
      const seen: Array<string> = [];
      const read = yield* readShardOverflowPreflightFacts(ENDPOINT).pipe(
        withApi(
          { ...correctRoutes, [GROUPS_PATH]: groupsRest([groupRest({ name: SHARD_OVERFLOW_RUNNER_LABEL })]) },
          seen
        )
      );
      assertNone(read.group);
      expect(decideShardOverflowPreflight(read)).toStrictEqual(["missing-group"]);
    })
  );

  it.effect("passes through the command and says what it checked", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      yield* runCommand(["--webhook-url", ENDPOINT]).pipe(withApi(correctRoutes, seen), withEnv);
      const output = yield* printed;
      expect(output).toContain(
        `shard-overflow-preflight: ok; ${SHARD_OVERFLOW_RUNNER_GROUP} admits only ${A.join(WORKFLOWS, ", ")} for ${REPOSITORY}, ${PARTNER}`
      );
      expect(output).not.toContain(HOOK_SECRET);
    })
  );

  it.effect("fails the command on an unrestricted group and names every problem", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const exit = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi(
          {
            ...correctRoutes,
            [GROUPS_PATH]: groupsRest([groupRest({ restricted_to_workflows: false, selected_workflows: [] })]),
            [HOOKS_PATH]: [hookRest(LIVE_ENDPOINT)],
          },
          seen
        ),
        withEnv,
        Effect.exit
      );
      expect(exit._tag).toBe("Failure");
      const output = yield* printed;
      expect(output).toContain("shard-overflow-preflight: workflows-unrestricted:");
      expect(output).toContain("shard-overflow-preflight: missing-webhook:");
      expect(output).toContain("2 problem(s); do not switch BEEP_SHARD_OVERFLOW on");
      expect(output).not.toContain(HOOK_SECRET);
    })
  );

  it.effect("fails closed when the group is missing or a listing cannot be read", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const missing = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi({ ...correctRoutes, [GROUPS_PATH]: groupsRest([defaultGroupRest]) }, seen),
        withEnv,
        Effect.exit
      );
      expect(missing._tag).toBe("Failure");
      const forbidden = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi({ ...correctRoutes, [GROUPS_PATH]: reply(403)({ message: "Must have admin rights" }) }, seen),
        withEnv,
        Effect.exit
      );
      expect(forbidden._tag).toBe("Failure");
      const malformed = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi({ ...correctRoutes, [GROUPS_PATH]: { runner_groups: [{ name: SHARD_OVERFLOW_RUNNER_GROUP }] } }, seen),
        withEnv,
        Effect.exit
      );
      expect(malformed._tag).toBe("Failure");
      const output = yield* printed;
      expect(output).toContain(`missing-group: no organization runner group is named ${SHARD_OVERFLOW_RUNNER_GROUP}`);
      expect(output).toContain("the runner group listing did not decode");
    })
  );

  it.effect("names every problem it finds, one line each", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      // A group with GitHub's defaults, and a webhook whose payload URL GitHub did not return.
      const defaults = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi(
          {
            ...correctRoutes,
            [GROUPS_PATH]: groupsRest([
              groupRest({
                visibility: "all",
                allows_public_repositories: false,
                restricted_to_workflows: false,
                selected_workflows: [],
              }),
            ]),
            [HOOKS_PATH]: [{ ...hookRest(ENDPOINT), config: { content_type: "json" } }],
          },
          seen
        ),
        withEnv,
        Effect.exit
      );
      expect(defaults._tag).toBe("Failure");
      // A restricted group that admits another workflow, open to a second repository.
      const widened = yield* runCommand(["--webhook-url", ENDPOINT]).pipe(
        withApi(
          {
            ...correctRoutes,
            [GROUPS_PATH]: groupsRest([
              groupRest({
                selected_workflows: [...WORKFLOWS, `${REPOSITORY}/.github/workflows/check.yml@refs/heads/main`],
              }),
            ]),
            [REPOSITORIES_PATH]: repositoriesRest([...REPOSITORIES, "beep-effect/other"]),
          },
          seen
        ),
        withEnv,
        Effect.exit
      );
      expect(widened._tag).toBe("Failure");
      const output = yield* printed;
      for (const problem of ShardOverflowPreflightProblem.literals) {
        expect(
          problem === "missing-group" || Str.includes(`shard-overflow-preflight: ${problem}: `)(output),
          problem
        ).toBe(true);
      }
      expect(output).toContain("4 problem(s)");
      expect(output).toContain("2 problem(s)");
      // The lines name what is expected: every workflow and both repositories.
      expect(output).toContain(
        `must admit exactly these 8 workflows, no more and no fewer: ${A.join(WORKFLOWS, ", ")}`
      );
      expect(output).toContain(
        `must admit exactly these 2 repositories, no more and no fewer: ${REPOSITORY}, ${PARTNER}`
      );
    })
  );
});
