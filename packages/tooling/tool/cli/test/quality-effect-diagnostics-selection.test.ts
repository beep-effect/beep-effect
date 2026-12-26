import { effectDiagnosticsAffectedPackages } from "@beep/repo-cli/commands/Quality/EffectDiagnostics";
import { CoverageScopeOwner, workspaceDependentOwners } from "@beep/repo-cli/test/Quality";
import { describe, expect, it } from "@effect/vitest";

describe("Effect diagnostics affected selection", () => {
  const owners = [
    CoverageScopeOwner.make({ packageName: "core", packagePath: "packages/core", hasCoverage: false }),
    CoverageScopeOwner.make({
      packageName: "mid",
      packagePath: "packages/mid",
      hasCoverage: true,
      workspaceDependencies: ["core"],
    }),
    CoverageScopeOwner.make({
      packageName: "leaf",
      packagePath: "apps/demo",
      hasCoverage: false,
      workspaceDependencies: ["mid"],
    }),
    CoverageScopeOwner.make({ packageName: "other", packagePath: "packages/other", hasCoverage: true }),
  ];
  it("includes transitive dependents without requiring coverage scripts", () => {
    expect(effectDiagnosticsAffectedPackages(owners, ["packages/core/src/index.ts"])).toEqual(["core", "leaf", "mid"]);
  });
  it("supports data-last selection and transitive graph traversal", () => {
    expect(effectDiagnosticsAffectedPackages(["packages/core/src/index.ts"])(owners)).toEqual(["core", "leaf", "mid"]);
    expect(workspaceDependentOwners(["core"])(owners)).toEqual(["leaf", "mid"]);
  });
  it("selects an edited leaf without unrelated workspaces", () => {
    expect(effectDiagnosticsAffectedPackages(owners, ["apps/demo/test/a.ts"])).toEqual(["leaf"]);
  });
  it("treats compiler policy and lockfile changes as global", () => {
    for (const file of [
      "tsconfig.base.json",
      "bun.lock",
      "package.json",
      "packages/tooling/tool/cli/src/commands/Quality/EffectDiagnostics.ts",
      "packages/tooling/tool/cli/src/commands/Ci/FlakeClass.ts",
      "packages/tooling/tool/cli/src/commands/Ci/JobLog.ts",
      "packages/tooling/tool/cli/src/commands/Ci/JobShape.ts",
      "packages/tooling/tool/cli/src/commands/Ci/TestRunLog.ts",
      "packages/tooling/tool/cli/src/commands/Gate/CheckProbe.ts",
      "packages/tooling/tool/cli/src/commands/VersionSync/internal/CoverageEnvironment.ts",
    ])
      expect(effectDiagnosticsAffectedPackages(owners, [file])).toEqual(["core", "leaf", "mid", "other"]);
  });
  it("does not match sibling prefixes or repository documentation", () => {
    expect(effectDiagnosticsAffectedPackages(owners, ["packages/core-extra/src/a.ts", "docs/a.md"])).toEqual([]);
  });
  it("handles deleted workspace source and duplicate changed paths", () => {
    expect(
      effectDiagnosticsAffectedPackages(owners, ["packages/core/src/deleted.ts", "packages/core/src/deleted.ts"])
    ).toEqual(["core", "leaf", "mid"]);
  });
});
