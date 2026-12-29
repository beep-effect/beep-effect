import {
  CheckoutRepository,
  checkoutRepositoryFromRemoteUrl,
  checkoutRepositoryStateKey,
  repositoryJsonLinesFileName,
} from "@beep/repo-cli/test/SharedInternals";
import {
  canonicalFleetOrigin,
  FleetRootEntry,
  fleetRepositoryKey,
  originUrlFromGitConfig,
  parseFleetRootsPathList,
  readConfiguredFleetRoots,
} from "@beep/repo-cli/test/Worktree";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A, O } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

const SCAN_TIMEOUT_MILLIS = 120_000;
const repository = CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" });

describe("fleet discovery roots", () => {
  it.layer(NodeServices.layer, { timeout: "120 seconds" })("fixture fleet", (it) => {
    it.effect(
      "BEEP_FLEET_ROOTS overrides roots.json, and roots.json decodes when the environment is unset",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const stateRoot = yield* fs.makeTempDirectoryScoped();
        const envList = `${stateRoot}/beep-effect*`;
        const path = yield* Path.Path;
        const stateDir = path.join(stateRoot, "github.com__beep-effect__beep-effect");
        yield* fs.makeDirectory(stateDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(stateDir, "roots.json"),
          `{"schemaVersion":"fleet-roots/v1","roots":[{"path":"${path.join(stateRoot, "beep", "seats")}"}]}\n`
        );
        const withEnv = (env: Record<string, string>) =>
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

        const fromFile = yield* readConfiguredFleetRoots(O.some(repository)).pipe(
          withEnv({ BEEP_FLEET_STATE_ROOT: stateRoot })
        );
        expect(O.getOrThrow(fromFile).source).toBe("file");
        expect(A.map(O.getOrThrow(fromFile).roots, (root) => root.path)).toEqual([
          path.join(stateRoot, "beep", "seats"),
        ]);

        const fromEnv = yield* readConfiguredFleetRoots(O.some(repository)).pipe(
          withEnv({ BEEP_FLEET_STATE_ROOT: stateRoot, BEEP_FLEET_ROOTS: envList })
        );
        expect(O.getOrThrow(fromEnv).source).toBe("env");
        expect(O.getOrThrow(fromEnv).roots[0]).toEqual(
          FleetRootEntry.make({ path: stateRoot, namePrefix: "beep-effect" })
        );
        // An unexpanded `~` (or any relative entry) would resolve against the cwd and shrink the fleet silently.
        const relative = yield* readConfiguredFleetRoots(O.some(repository)).pipe(
          withEnv({ BEEP_FLEET_STATE_ROOT: stateRoot, BEEP_FLEET_ROOTS: "~/projects/beep/seats" }),
          Effect.flip
        );
        expect(relative.message).toContain("absolute");

        yield* fs.writeFileString(path.join(stateDir, "roots.json"), '{"schemaVersion":"fleet-roots/v1","roots":[]}\n');
        const refused = yield* readConfiguredFleetRoots(O.some(repository)).pipe(
          withEnv({ BEEP_FLEET_STATE_ROOT: stateRoot }),
          Effect.flip
        );
        expect(refused.message).toContain("fleet roots document");
      }),
      SCAN_TIMEOUT_MILLIS
    );

    it.effect(
      "roots resolution: a known repository without roots.json reads as unset, and an unreadable state file fails loudly",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const stateRoot = yield* fs.makeTempDirectoryScoped();
        const withState = Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { BEEP_FLEET_STATE_ROOT: stateRoot } })
        );
        const unset = yield* readConfiguredFleetRoots(O.some(repository)).pipe(withState);
        expect(O.isNone(unset)).toBe(true);
        // A directory where the state file should be is not "missing": the read fails instead of reading as unset.
        const blocked = path.join(stateRoot, "github.com__beep-effect__beep-effect", "roots.json");
        yield* fs.makeDirectory(blocked, { recursive: true });
        const refused = yield* readConfiguredFleetRoots(O.some(repository)).pipe(withState, Effect.flip);
        expect(refused.message).toContain(`Failed to read ${blocked}.`);
      }),
      SCAN_TIMEOUT_MILLIS
    );
  });
});

describe("fleet roots documents", () => {
  it("canonicalizes a local origin path with a trailing slash and a .git suffix", () => {
    expect(canonicalFleetOrigin("/srv/git/beep-effect.git/")).toBe("/srv/git/beep-effect");
    expect(canonicalFleetOrigin("/srv/git/beep-effect")).toBe("/srv/git/beep-effect");
  });
  it("parses a BEEP_FLEET_ROOTS path list, prefix entries included", () => {
    const roots = O.getOrThrow(parseFleetRootsPathList(" /p/beep-effect* : /p/beep/seats ::/p/beep/lanes "));
    expect(roots).toEqual([
      FleetRootEntry.make({ path: "/p", namePrefix: "beep-effect" }),
      FleetRootEntry.make({ path: "/p/beep/seats" }),
      FleetRootEntry.make({ path: "/p/beep/lanes" }),
    ]);
    expect(O.isNone(parseFleetRootsPathList(" : "))).toBe(true);
  });

  it("reads the origin URL from git config text and keys github remotes in either spelling", () => {
    const config =
      '[core]\n\tbare = false\n[remote "upstream"]\n\turl = git@github.com:other/repo.git\n' +
      '[remote "origin"]\n\turl = https://github.com/Beep-Effect/beep-effect.git\n\tfetch = +refs/heads/*\n';
    const url = O.getOrThrow(originUrlFromGitConfig(config));
    expect(url).toBe("https://github.com/Beep-Effect/beep-effect.git");
    const https = O.getOrThrow(checkoutRepositoryFromRemoteUrl(url));
    const scp = O.getOrThrow(checkoutRepositoryFromRemoteUrl("git@github.com:beep-effect/beep-effect.git"));
    expect({ ...https }).toEqual({ ...scp });
    expect(O.isNone(checkoutRepositoryFromRemoteUrl("/srv/git/beep-effect.git"))).toBe(true);
    const gitlab = O.getOrThrow(checkoutRepositoryFromRemoteUrl("git@gitlab.example.com:Team/App.git"));
    expect([gitlab.host, gitlab.owner, gitlab.name]).toEqual(["gitlab.example.com", "team", "app"]);
  });
});

describe("checkout repository partitions", () => {
  it("keeps every GitHub store file name byte-identical", () => {
    const repository = CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" });
    expect(repositoryJsonLinesFileName(repository)).toBe("github.com__beep-effect__beep-effect.jsonl");
  });

  it("keys repositories apart where an underscore could blur the __ delimiter", () => {
    const key = (owner: string, name: string) =>
      checkoutRepositoryStateKey({ host: "gitlab.example.com", owner, name });
    expect(key("team__app", "repo")).toBe("gitlab.example.com__team%5F%5Fapp__repo");
    expect(key("team", "app__repo")).toBe("gitlab.example.com__team__app%5F%5Frepo");
    expect(key("team_", "_api")).toBe("gitlab.example.com__team%5F__%5Fapi");
    expect(key("team", "__api")).toBe("gitlab.example.com__team__%5F%5Fapi");
    expect(key("beep-effect", "beep_effect")).toBe("gitlab.example.com__beep-effect__beep_effect");
    const split = CheckoutRepository.make({ host: "gitlab.example.com", owner: "team__app", name: "repo" });
    expect(fleetRepositoryKey(split)).toBe(checkoutRepositoryStateKey(split));
  });
  it("keeps a repository named like a store suffix out of its sibling's variant file", () => {
    const presenceNamed = CheckoutRepository.make({ host: "gitlab.example.com", owner: "team", name: "repo.presence" });
    expect(repositoryJsonLinesFileName(presenceNamed)).toBe("gitlab.example.com__team__repo%2Epresence.jsonl");
    expect(checkoutRepositoryStateKey({ host: "gitlab.example.com", owner: "team", name: "repo.presenced" })).toBe(
      "gitlab.example.com__team__repo.presenced"
    );
  });
  it.effect.prop(
    "gives two repositories one state key only when they are the same repository",
    [CheckoutRepository, CheckoutRepository],
    ([left, right]) =>
      Effect.sync(() => {
        const sameRepository = left.host === right.host && left.owner === right.owner && left.name === right.name;
        expect(checkoutRepositoryStateKey(left) === checkoutRepositoryStateKey(right)).toBe(sameRepository);
      }),
    { arbitrary: fcRuns(200) }
  );
});
