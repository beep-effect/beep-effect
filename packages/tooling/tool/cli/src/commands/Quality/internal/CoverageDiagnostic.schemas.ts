import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Quality/internal/CoverageDiagnostic.schemas")

/**
 * **Example** (Select the line metric)
 *
 * ```ts
 * import { CoverageMetricName } from "@beep/repo-cli/test/Quality"
 * console.log(CoverageMetricName.Enum.lines)
 * ```
 *
 * @category schemas
 */
export const CoverageMetricName = LiteralKit(["branches", "functions", "lines", "statements"]).pipe(
  $I.annoteSchema("CoverageMetricName", {
    description: "Coverage metric names tracked by the regression baseline."
  })
)

/** @category type-level */
export type CoverageMetricName = typeof CoverageMetricName.Type

const packageFields = { packageName: S.String, packagePath: S.String }
const metricFields = { ...packageFields, metric: CoverageMetricName, filePath: S.OptionFromOptionalKey(S.String) }

/**
 * **Details**
 *
 * A regression records the judge's result. It carries no claim about which revision caused the drop.
 * A runtime mismatch requires a successfully observed version from the runtime probe.
 *
 * **Example** (Classify a package without a baseline)
 *
 * ```ts
 * import { CoverageDiagnostic } from "@beep/repo-cli/test/Quality"
 * const row = CoverageDiagnostic.cases["missing-baseline"].make({
 *   packageName: "@beep/example",
 *   packagePath: "packages/example"
 * })
 * console.log(row._tag) // "missing-baseline"
 * ```
 *
 * @category schemas
 */
export const CoverageDiagnostic = S.TaggedUnion({
  regression: {
    ...metricFields,
    reason: S.Literals(["baseline-drop", "new-uncovered-file", "self-judge-lowering-withheld"])
  },
  "baseline-raise": metricFields,
  "below-minimum": metricFields,
  "removed-baseline": packageFields,
  "missing-baseline": packageFields,
  "missing-summary": { packageName: S.String },
  "missing-disposition": { packageName: S.String },
  "wrong-runtime": {
    expectedVersion: S.String,
    actualVersion: S.String,
    packageName: S.optionalKey(S.String)
  },
  "missing-producer-artifact": { partitionId: S.String },
  "failed-producer-artifact": packageFields
}).pipe(
  $I.annoteSchema("CoverageDiagnostic", {
    description: "Evidence attached to a coverage failure or missing-baseline warning."
  })
)

/** @category type-level */
export type CoverageDiagnostic = typeof CoverageDiagnostic.Type
