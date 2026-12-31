import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import {
  FallowReportOk,
  FallowReportToolFailed,
  PositiveExitStatus,
  csvValues,
  extractJsonDocumentText,
  failedFallowInvocationMessage,
  fallowEnvelopeFileName,
  fallowFeatureArgsForTesting,
  reportInvariantDiagnosticsForTesting,
  resolveFallowBaseRefForTesting,
  unknownRecordProperty,
  workflowYamlValueForTesting
} from "@beep/repo-cli/test/Quality"

it("trims comma-separated Fallow options and drops empty entries", () => {
  expect(csvValues(" health, ,audit,, health ")).toEqual(["health", "audit", "health"])
  expect(csvValues(" , ")).toEqual([])
})

it("reads defined Fallow fields in either call form and rejects missing input", () => {
  expect(unknownRecordProperty({ count: 0 }, "count")).toEqual(O.some(0))
  expect(unknownRecordProperty("advisory")({ advisory: false })).toEqual(O.some(false))
  expect(unknownRecordProperty({}, "count")).toEqual(O.none())
  expect(unknownRecordProperty("count")(null)).toEqual(O.none())
})

it("extracts a nested Fallow document from command output only when braces are present", () => {
  const document = '{\n  "summary": {"issues": 0}\n}'
  expect(extractJsonDocumentText(`banner\n${document}\ndone`)).toEqual(O.some(document))
  expect(extractJsonDocumentText("no report")).toEqual(O.none())
})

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
      "ledgers/fallow.health.regression-baseline.jsonc",
      "--top",
      "50"
    ])
  }
)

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
  findingAttributionSummary: { introduced: 0, inheritedAdjacent: 0, notApplicable: 5 }
} as const

it("names where a red Fallow lane's findings are, under the ids its envelope counts", () => {
  const blocking = (index: number) => ({
    id: `health-not-applicable-complexity-findings-${index}`,
    featureFamily: "health" as const,
    attribution: "not-applicable" as const,
    parser: "fallow-json",
    subCategory: "complexity-findings",
    blocking: index < 5,
    sourceRef: "health.findings"
  })
  const envelope = (count: number) =>
    FallowReportOk.make({
      ...redEnvelopeFields,
      exitStatus: 1,
      report: { findingCount: count, findings: A.makeBy(count, (index) => blocking(index + 1)) }
    })
  const location = "  - src/HostRuns.ts:367 complexity waitForHostSlot (cognitive 14, cyclomatic 9)"
  expect(failedFallowInvocationMessage(envelope(1), [location])).toBe(
    `Fallow health exited 1 with 1 blocking finding(s) in an ok envelope: health-not-applicable-complexity-findings-1.\n${location}`
  )
  const several = failedFallowInvocationMessage([])(envelope(5))
  expect(several).toContain("with 4 blocking finding(s)")
  expect(several).toContain("findings-3 and 1 more.")
  expect(several).not.toContain("\n")
})

it("prints what Fallow wrote to stderr when it gave no report", () => {
  const envelope = FallowReportToolFailed.make({
    ...redEnvelopeFields,
    exitStatus: PositiveExitStatus.make(2),
    stderrExcerpt: "no config"
  })
  expect(failedFallowInvocationMessage(envelope, [])).toBe(
    "Fallow health failed with status tool-failed (exit 2): no config"
  )
})

it("names the envelope files the workflow reads by feature and mode", () => {
  expect(fallowEnvelopeFileName("audit", false)).toBe("audit.check.json")
  expect(fallowEnvelopeFileName("health", true)).toBe("health.advisory.json")
})

it("reports malformed Fallow failure attribution and exit invariants", () => {
  expect(
    reportInvariantDiagnosticsForTesting({
      attributionKinds: [],
      exitStatus: 1,
      findingAttributionSummary: {
        inheritedAdjacent: 2,
        introduced: 1,
        notApplicable: 3
      },
      status: "tool-failed"
    })
  ).toEqual(
    expect.arrayContaining([
      expect.stringContaining("introduced attribution count must be 0"),
      expect.stringContaining("inheritedAdjacent attribution count must be 0"),
      expect.stringContaining("notApplicable attribution count must be 0"),
      expect.stringContaining("attributionKinds")
    ])
  )

  expect(
    reportInvariantDiagnosticsForTesting({
      attributionKinds: ["not-applicable"],
      exitStatus: 0,
      findingAttributionSummary: {
        inheritedAdjacent: 0,
        introduced: 0,
        notApplicable: 0
      },
      status: "tool-failed"
    })
  ).toEqual(["Fallow tool-failed envelope exitStatus must be positive."])
})

it.effect("reads workflow YAML into a plain value", () =>
  Effect.gen(function* () {
    const workflowYamlValueForTesting1 = yield* workflowYamlValueForTesting(
      ".github/workflows/check.yml",
      "name: Check\non: [push]\n"
    )
    expect(workflowYamlValueForTesting1).toEqual({
      name: "Check",
      on: ["push"]
    })
  })
)

it.effect("fails malformed workflow YAML with the file, the parser cause and exit code 1", () =>
  Effect.gen(function* () {
    const error = yield* workflowYamlValueForTesting(".github/workflows/bad.yml", "jobs: [unclosed\n").pipe(
      Effect.asVoid,
      Effect.flip
    )
    expect(error.message).toMatch(/^Invalid workflow YAML \.github\/workflows\/bad\.yml: \S/)
    expect(error.exitCode).toBe(1)
  })
)

it("never resolves an empty Fallow base ref", () => {
  expect(resolveFallowBaseRefForTesting("", {})).toBe("origin/main")
  expect(resolveFallowBaseRefForTesting("  ", {})).toBe("origin/main")
  expect(resolveFallowBaseRefForTesting("", { GITHUB_BASE_REF: "release" })).toBe("origin/release")
  expect(resolveFallowBaseRefForTesting("origin/next", { GITHUB_BASE_REF: "release" })).toBe("origin/next")
})
