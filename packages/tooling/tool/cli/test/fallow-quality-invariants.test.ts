import {
  FALLOW_LOCATIONS_MAX,
  FallowReportOk,
  FallowReportToolFailed,
  failedFallowInvocationMessage,
  fallowFeatureArgsForTesting,
  fallowFindingLocations,
  inheritedCodemodClonesForTesting,
  PositiveExitStatus,
  reportInvariantDiagnosticsForTesting,
  resolveFallowBaseRefForTesting,
  workflowYamlValueForTesting,
} from "@beep/repo-cli/test/Quality";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

// Without a section flag Fallow also computes hotspots and change coupling from git
// history, about 110 s per run here after any commit that changes a file (audit M17).
it.each(["origin/main", "refs/heads/parent"])(
  "runs health against %s on the complexity and file-score sections only",
  (base) => {
    expect(fallowFeatureArgsForTesting("health", { base, quiet: true })).toEqual([
      "run",
      "fallow",
      "--",
      "health",
      "--config",
      ".fallowrc.jsonc",
      "--changed-since",
      base,
      "--complexity",
      "--file-scores",
      "--format",
      "json",
      "--quiet",
      "--baseline",
      "standards/fallow.health.regression-baseline.jsonc",
      "--top",
      "50",
    ]);
  }
);

const redEnvelopeFields = {
  toolVersion: "fallow 3.34.1",
  command: "fallow health",
  subcommand: "health",
  baseRef: "origin/main",
  generatedAt: "2026-12-24T00:00:00.000Z",
  advisory: false,
  dirtyWorktree: false,
  reportPath: ".beep/fallow/health.check.json",
  rawOutputRef: ".beep/fallow/raw/health.check.combined.txt",
  attributionKinds: ["not-applicable"],
  findingAttributionSummary: { introduced: 0, inheritedAdjacent: 0, notApplicable: 5 },
} as const;

it("names where a red Fallow lane's findings are, under the ids its envelope counts", () => {
  const blocking = (index: number) => ({
    id: `health-not-applicable-complexity-findings-${index}`,
    featureFamily: "health" as const,
    attribution: "not-applicable" as const,
    parser: "fallow-json",
    subCategory: "complexity-findings",
    blocking: index < 5,
    sourceRef: "health.findings",
  });
  const envelope = (count: number) =>
    FallowReportOk.make({
      ...redEnvelopeFields,
      exitStatus: 1,
      report: { findingCount: count, findings: A.makeBy(count, (index) => blocking(index + 1)) },
    });
  const location = "  - src/HostRuns.ts:367 complexity waitForHostSlot (cognitive 14, cyclomatic 9)";
  expect(failedFallowInvocationMessage(envelope(1), [location])).toBe(
    `Fallow health exited 1 with 1 blocking finding(s) in an ok envelope: health-not-applicable-complexity-findings-1.\n${location}`
  );
  const several = failedFallowInvocationMessage([])(envelope(5));
  expect(several).toContain("with 4 blocking finding(s)");
  expect(several).toContain("findings-3 and 1 more.");
  expect(several).not.toContain("\n");
});

it("prints what Fallow wrote to stderr when it gave no report", () => {
  const envelope = FallowReportToolFailed.make({
    ...redEnvelopeFields,
    exitStatus: PositiveExitStatus.make(2),
    stderrExcerpt: "no config",
  });
  expect(failedFallowInvocationMessage(envelope, [])).toBe(
    "Fallow health failed with status tool-failed (exit 2): no config"
  );
});

it("reports malformed Fallow failure attribution and exit invariants", () => {
  expect(
    reportInvariantDiagnosticsForTesting({
      attributionKinds: [],
      exitStatus: 1,
      findingAttributionSummary: {
        inheritedAdjacent: 2,
        introduced: 1,
        notApplicable: 3,
      },
      status: "tool-failed",
    })
  ).toEqual(
    expect.arrayContaining([
      expect.stringContaining("introduced attribution count must be 0"),
      expect.stringContaining("inheritedAdjacent attribution count must be 0"),
      expect.stringContaining("notApplicable attribution count must be 0"),
      expect.stringContaining("attributionKinds"),
    ])
  );

  expect(
    reportInvariantDiagnosticsForTesting({
      attributionKinds: ["not-applicable"],
      exitStatus: 0,
      findingAttributionSummary: {
        inheritedAdjacent: 0,
        introduced: 0,
        notApplicable: 0,
      },
      status: "tool-failed",
    })
  ).toEqual(["Fallow tool-failed envelope exitStatus must be positive."]);
});

const cloneFile = "packages/example/src/Options.ts";
const renameSite = {
  ruleId: "exact-optional-keys",
  facet: "optional",
  filePath: cloneFile,
  line: 10,
  column: 3,
  before: "optional",
  after: "optionalKey",
};
const writeReport = {
  mode: "write",
  rules: ["exact-optional-keys"],
  paths: [cloneFile],
  filesScanned: 1,
  candidateFiles: 1,
  filesChanged: [cloneFile],
  facetCounts: [],
  sites: [renameSite],
  residue: [],
  quarantines: [],
};
const cloneDocument = {
  duplication: {
    clone_groups: [{ introduced: true, instances: [{ file: cloneFile, start_line: 8, end_line: 15 }] }],
  },
};
const renameDiff = A.join(
  [
    `diff --git a/${cloneFile} b/${cloneFile}`,
    `--- a/${cloneFile}`,
    `+++ b/${cloneFile}`,
    "@@ -10 +10 @@",
    "-S.optional(S.String)",
    "+S.optionalKey(S.String)",
  ],
  "\n"
);

it("attributes only identifier renames at sites recorded by registered write reports", () => {
  expect(inheritedCodemodClonesForTesting(cloneDocument, renameDiff, [writeReport])).toEqual([0]);
  expect(inheritedCodemodClonesForTesting(cloneDocument, renameDiff, [])).toEqual([]);
  expect(inheritedCodemodClonesForTesting(cloneDocument, renameDiff, [{ ...writeReport, mode: "dry-run" }])).toEqual(
    []
  );
  expect(inheritedCodemodClonesForTesting(cloneDocument, renameDiff, [{ ...writeReport, rules: ["unknown"] }])).toEqual(
    []
  );
  expect(
    inheritedCodemodClonesForTesting(cloneDocument, renameDiff, [
      { ...writeReport, sites: [{ ...renameSite, column: 4 }] },
    ])
  ).toEqual([]);
});

it("keeps mixed edits, additions, string changes and incomplete evidence introduced", () => {
  const mixed = Str.replace("+S.optionalKey(S.String)", "+S.optionalKey(S.Number)")(renameDiff);
  expect(inheritedCodemodClonesForTesting(cloneDocument, mixed, [writeReport])).toEqual([]);
  const addition = Str.replace("@@ -10 +10 @@\n-S.optional(S.String)", "@@ -9,0 +10 @@")(renameDiff);
  expect(inheritedCodemodClonesForTesting(cloneDocument, addition, [writeReport])).toEqual([]);
  const strings = Str.replace(
    "+S.optionalKey(S.String)",
    '+"optionalKey"'
  )(Str.replace("-S.optional(S.String)", '-"optional"')(renameDiff));
  expect(
    inheritedCodemodClonesForTesting(cloneDocument, strings, [
      { ...writeReport, sites: [{ ...renameSite, column: 2 }] },
    ])
  ).toEqual([]);
  expect(inheritedCodemodClonesForTesting({}, renameDiff, [writeReport])).toEqual([]);
  expect(inheritedCodemodClonesForTesting(cloneDocument, "", [writeReport])).toEqual([]);
});

it("does not let a rename in one instance hide an unregistered edit in another", () => {
  const sibling = "packages/example/src/Sibling.ts";
  const document = {
    duplication: {
      clone_groups: [
        {
          introduced: true,
          instances: [
            { file: cloneFile, start_line: 8, end_line: 15 },
            { file: sibling, start_line: 8, end_line: 15 },
          ],
        },
      ],
    },
  };
  const siblingDiff = Str.replaceAll(cloneFile, sibling)(renameDiff);
  expect(inheritedCodemodClonesForTesting(document, `${renameDiff}\n${siblingDiff}`, [writeReport])).toEqual([]);
});

it("locates the introduced clones beside an accepted rename, and spends no line of the cap on it", () => {
  const [renamed] = cloneDocument.duplication.clone_groups;
  const copied = (line: number) => ({
    introduced: true,
    instances: [{ file: "packages/example/src/Copied.ts", start_line: line, end_line: line + 7 }],
  });
  const document = {
    duplication: { clone_groups: [renamed, ...A.makeBy(FALLOW_LOCATIONS_MAX, (index) => copied(index + 1))] },
  };
  const accepted = inheritedCodemodClonesForTesting(document, renameDiff, [writeReport]);
  expect(accepted).toEqual([0]);
  const lines = fallowFindingLocations(document, "audit", accepted);
  expect(lines).toHaveLength(FALLOW_LOCATIONS_MAX);
  expect(lines[0]).toBe("  - packages/example/src/Copied.ts:1 duplication");
  expect(fallowFindingLocations(document, "audit", [])[0]).toBe(`  - ${cloneFile}:8 duplication`);
});

it.effect("reads workflow YAML into a plain value", () =>
  Effect.gen(function* () {
    const workflowYamlValueForTesting1 = yield* workflowYamlValueForTesting(
      ".github/workflows/check.yml",
      "name: Check\non: [push]\n"
    );
    expect(workflowYamlValueForTesting1).toEqual({
      name: "Check",
      on: ["push"],
    });
  })
);

it.effect("fails malformed workflow YAML with the file, the parser cause and exit code 1", () =>
  Effect.gen(function* () {
    const error = yield* workflowYamlValueForTesting(".github/workflows/bad.yml", "jobs: [unclosed\n").pipe(
      Effect.asVoid,
      Effect.flip
    );
    expect(error.message).toMatch(/^Invalid workflow YAML \.github\/workflows\/bad\.yml: \S/);
    expect(error.exitCode).toBe(1);
  })
);

// The lane scripts pass `--base "$BEEP_PROOF_BASE"`; with the variable unset that is `--base ""`, which
// once failed fallow:audit:check as `unable to resolve base ref : unknown ref ''` (2026-11-19).
it("never resolves an empty Fallow base ref", () => {
  expect(resolveFallowBaseRefForTesting("", {})).toBe("origin/main");
  expect(resolveFallowBaseRefForTesting("  ", { BEEP_YEET_PROOF_BASE: "" })).toBe("origin/main");
  expect(resolveFallowBaseRefForTesting("", { BEEP_YEET_PROOF_BASE: "0123abc" })).toBe("0123abc");
  expect(resolveFallowBaseRefForTesting("", { GITHUB_BASE_REF: "release" })).toBe("origin/release");
  expect(resolveFallowBaseRefForTesting("", { BEEP_YEET_PROOF_BASE: "0123abc", GITHUB_BASE_REF: "release" })).toBe(
    "0123abc"
  );
  expect(resolveFallowBaseRefForTesting("origin/next", { BEEP_YEET_PROOF_BASE: "0123abc" })).toBe("origin/next");
});
