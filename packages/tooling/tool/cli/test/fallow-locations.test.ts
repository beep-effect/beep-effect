import {
  CoverageBaselineDropFailure,
  CoverageUncoveredLines,
  FALLOW_LOCATIONS_MAX,
  fallowFindingLocations,
  filesTouchSource,
  renderLocatedCoverageFailures,
} from "@beep/repo-cli/test/Quality";
import { Percentage } from "@beep/schema/Percentage";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as O from "effect/Option";
import type { CoverageMetricName } from "@beep/repo-cli/test/Quality";

describe("Fallow finding locations", () => {
  it("locates the complexity findings of a health report", () => {
    expect(
      fallowFindingLocations(
        "health",
        []
      )({
        kind: "health",
        findings: [
          { path: "src/HostRuns.ts", line: 367, name: "waitForHostSlot", cognitive: 14, cyclomatic: 9 },
          { path: "src/HostRuns.ts", name: "noLine", cognitive: 14 },
          { name: "nowhere" },
          "not a finding",
        ],
      })
    ).toEqual([
      "  - src/HostRuns.ts:367 complexity waitForHostSlot (cognitive 14, cyclomatic 9)",
      "  - src/HostRuns.ts complexity noLine",
    ]);
  });

  it("locates an audit's findings, without inherited ones and clones between tests", () => {
    const clone = (introduced: boolean, ...files: ReadonlyArray<string>) => ({
      introduced,
      instances: A.map(files, (file) => ({ file, start_line: 10 })),
    });
    expect(
      fallowFindingLocations(
        "audit",
        []
      )({
        complexity: {
          findings: [
            { path: "src/a.ts", line: 3, name: "run", introduced: true },
            { path: "src/old.ts", line: 9, name: "old", introduced: false },
          ],
        },
        dead_code: {
          summary: { total: 1 },
          unused_exports: [{ path: "src/b.ts", line: 4, export_name: "unused", introduced: true }],
        },
        duplication: {
          clone_groups: [
            clone(true, "packages/a/src/c.ts", "packages/a/src/d.ts"),
            clone(true, "packages/a/test/c.test.ts", "packages/a/test/d.test.ts"),
            clone(false, "packages/a/src/e.ts", "packages/a/src/f.ts"),
            { introduced: true },
            { introduced: true, instances: [{ start_line: 3 }] },
          ],
        },
      })
    ).toEqual([
      "  - src/a.ts:3 complexity run",
      "  - src/b.ts:4 unused-exports unused",
      "  - packages/a/src/c.ts:10, packages/a/src/d.ts:10 duplication",
    ]);
  });

  it("locates every dead-code rule by its own position and subject fields", () => {
    expect(
      fallowFindingLocations(
        "dead-code",
        []
      )({
        entry_points: { total: 3 },
        unused_enum_members: [{ path: "src/a.ts", line: 1, member_name: "Old" }],
        unlisted_dependencies: [{ package_name: "zod", imported_from: [{ path: "src/b.ts", line: 2 }] }],
        unresolved_imports: [{ path: "src/c.ts", line: 3, specifier: "./gone.ts" }],
        circular_dependencies: [{ edges: [{ path: "src/d.ts", line: 4 }, { path: "src/e.ts" }] }],
        duplicate_exports: [{ export_name: "same", locations: [{ path: "src/f.ts", line: 5 }] }],
        workspace_diagnostics: [{ path: "package.json" }],
        next_steps: [{ path: "package.json" }],
      })
    ).toEqual([
      "  - src/a.ts:1 unused-enum-members Old",
      "  - src/b.ts:2 unlisted-dependencies zod",
      "  - src/c.ts:3 unresolved-imports ./gone.ts",
      "  - src/d.ts:4, src/e.ts circular-dependencies",
      "  - src/f.ts:5 duplicate-exports same",
    ]);
  });

  it("prints no control character of a reported path", () => {
    expect(
      fallowFindingLocations({ findings: [{ path: "src/a\n::error::b\u001b[31m.ts", line: 1 }] }, "health", [])
    ).toEqual(["  - src/a[control]::error::b[control][31m.ts:1 complexity"]);
  });

  it("counts the findings past the cap", () => {
    const findings = A.makeBy(FALLOW_LOCATIONS_MAX + 2, (index) => ({ path: `src/${index}.ts`, line: 1 }));
    const lines = fallowFindingLocations("health", [])({ findings });
    expect(lines).toHaveLength(FALLOW_LOCATIONS_MAX + 1);
    expect(A.last(lines)).toMatchObject({ value: "  - and 2 more" });
  });

  it.each(["boundaries", "flags", "security", "fix-preview"] as const)("has no line for advisory %s", (feature) => {
    expect(fallowFindingLocations({ findings: [{ path: "src/a.ts", line: 1 }] }, feature, [])).toEqual([]);
  });

  it("has no line for a report of another shape", () => {
    expect(fallowFindingLocations("not a report", "audit", [])).toEqual([]);
    expect(fallowFindingLocations([1], "dead-code", [])).toEqual([]);
  });

  it("tells a clone in source from a clone between tests, with either path separator", () => {
    expect(filesTouchSource(["packages\\a\\src\\a.ts"])).toBe(true);
    expect(filesTouchSource(["packages/a/test/a.test.ts", ""])).toBe(false);
  });
});

describe("located coverage failures", () => {
  const file = "packages/example/src/index.ts";
  const failure = (metric: CoverageMetricName, filePath?: string) =>
    CoverageBaselineDropFailure.make({
      actual: Percentage.make(96),
      baseline: Percentage.make(100),
      metric,
      filePath: O.fromUndefinedOr(filePath),
      packageName: "@beep/example",
      packagePath: "packages/example",
    });
  const uncovered = (branches: ReadonlyArray<number>) => ({
    [file]: CoverageUncoveredLines.make({ lines: [], statements: [], functions: [], branches }),
  });

  it("follows a failure with its uncovered lines as ranges", () => {
    expect(renderLocatedCoverageFailures([failure("branches", file)], uncovered([41, 42, 43, 60]))).toEqual([
      `  - @beep/example (${file}) branches: 96 < 100`,
      `    uncovered branches at ${file}:41-43,60`,
    ]);
  });

  it("counts the ranges past the cap", () => {
    const lines = renderLocatedCoverageFailures(uncovered(A.makeBy(23, (index) => index * 2 + 1)))([
      failure("branches", file),
    ]);
    expect(lines[1]).toContain(":1,3,5,");
    expect(lines[1]).toContain(",39 and 3 more");
  });

  it("prints the failure alone for a package, an unlisted file and a metric with no line", () => {
    const failures = [failure("branches"), failure("branches", "src/other.ts"), failure("functions", file)];
    expect(renderLocatedCoverageFailures(failures, uncovered([41]))).toHaveLength(3);
  });
});
