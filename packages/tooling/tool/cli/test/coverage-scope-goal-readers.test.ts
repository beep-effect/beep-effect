import { CiGoalDocument } from "@beep/repo-cli/commands/Ci";
import {
  CoverageScopeOwner,
  planCoverageAffectedScope,
  workspaceCoverageScopeOwners,
} from "@beep/repo-cli/test/Quality";
import { workspaceSubject } from "@beep/repo-cli-kit/CheckoutSubject";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { it } from "@beep/test-runner";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { currentCheckoutInventory, skipWhenCheckoutPruned } from "./support/CheckoutSkip.ts";

const isGoalDocument = S.is(CiGoalDocument);

const owner = (packageName: string, packagePath: string) =>
  CoverageScopeOwner.make({ packageName, packagePath, hasCoverage: true });

const owners = [owner("@beep/repo-cli", "packages/tooling/tool/cli"), owner("@beep/b", "packages/b")];

// #3101 (cbc647e52e8): five goals-only paths that ran repo-cli coverage for 46 minutes.
const PR_3101 = [
  "goals/alchemy-vault-sync-slice/README.md",
  "goals/alchemy-vault-sync-slice/SPEC.md",
  "goals/alchemy-vault-sync-slice/decisions/2026-11-10-third-goals-only-re-final-after-2962-merged-before-readiness.md",
  "goals/alchemy-vault-sync-slice/ops/manifest.json",
  "goals/alchemy-vault-sync-slice/research/OPPORTUNITIES.md",
];

const RUNNER_MANIFEST = "goals/speed-loop/ops/manifest.json";

const NOOP = { _tag: "noop" };

describe("coverage scope of goal packet paths", () => {
  it("plans #3101's goals-only diff as noop", () => {
    expect(planCoverageAffectedScope(owners, PR_3101)).toEqual(NOOP);
  });

  it("plans a packet manifest alone as noop", () => {
    expect(planCoverageAffectedScope(owners, ["goals/demo-packet/ops/manifest.json"])).toEqual(NOOP);
  });

  it("plans a packet document as noop", () => {
    expect(isGoalDocument(RUNNER_MANIFEST)).toBe(true);
    expect(planCoverageAffectedScope(owners, [RUNNER_MANIFEST])).toEqual(NOOP);
    expect(planCoverageAffectedScope(owners, ["goals/speed-loop/README.md"])).toEqual(NOOP);
  });

  it.each([
    "goals/demo-packet/ops/data.json",
    "goals/demo-packet/research/x.json",
    "goals/demo-packet/history/evidence/y.json",
    "goals/demo-packet/ops/run.sh",
    "goals/demo-packet/ops/check-scope.ts",
  ])("plans packet file %s as noop", (file) => {
    expect(planCoverageAffectedScope(owners, [file])).toEqual(NOOP);
  });

  it("selects only the code owner of a diff that mixes code with a packet manifest", () => {
    expect(planCoverageAffectedScope(owners, ["packages/b/src/B.ts", "goals/demo-packet/ops/manifest.json"])).toEqual({
      _tag: "selected",
      packageNames: ["@beep/b"],
      dependentPackageNames: [],
    });
  });
});

it.layer(NodeServices.layer, { timeout: "60 seconds" })("goal packet paths in the live workspace", (it) => {
  it.effect("plans #3101 and the speed-loop manifest as noop against the live workspace", () =>
    Effect.gen(function* () {
      const repoRoot = yield* findRepoRoot();
      const workspace = yield* workspaceCoverageScopeOwners(repoRoot);
      expect(planCoverageAffectedScope(workspace, PR_3101)).toEqual(NOOP);
      expect(planCoverageAffectedScope(workspace, [RUNNER_MANIFEST])).toEqual(NOOP);
    })
  );

  for (const entry of A.filter(owners, (owner) => owner.packageName !== "@beep/b")) {
    it.effect(`places synthetic owner ${entry.packageName} at its live package directory`, (ctx) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const inventory = yield* currentCheckoutInventory;
        skipWhenCheckoutPruned(ctx, inventory, [workspaceSubject(entry.packageName)]);
        // Canonical, as workspace discovery resolves member containment against the real root.
        const found = yield* findRepoRoot();
        const repoRoot = yield* fs.realPath(found);
        const workspace = yield* workspaceCoverageScopeOwners(repoRoot);
        const manifest = yield* fs.exists(path.join(repoRoot, entry.packagePath, "package.json"));
        expect(manifest, entry.packagePath).toBe(true);
        expect(
          A.some(workspace, (live) => live.packageName === entry.packageName && live.packagePath === entry.packagePath),
          entry.packageName
        ).toBe(true);
      })
    );
  }
});
