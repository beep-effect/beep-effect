import {
  CoverageFileBaseline,
  CoveragePackageBaseline,
  CoverageRegressionBaseline,
  CoverageUncoveredCounts,
} from "@beep/repo-cli/test/Quality";
import { Percentage } from "@beep/schema/Percentage";
import { dual } from "effect/Function";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";

type VitestCoverageMetric = {
  readonly total: number;
  readonly covered: number;
  readonly skipped: number;
  readonly pct: number | "Unknown";
};

type VitestCoverageMetrics = {
  readonly lines: VitestCoverageMetric;
  readonly statements: VitestCoverageMetric;
  readonly branches: VitestCoverageMetric;
  readonly functions: VitestCoverageMetric;
};

/**
 * Gives every coverage metric the same percentage.
 *
 * **Example** (Read one metric)
 *
 * ```ts
 * import { coveragePercentages } from "./CoverageBaselines.ts"
 *
 * console.log(coveragePercentages(50).branches) // 50
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const coveragePercentages = (value: number) => ({
  lines: Percentage.make(value),
  statements: Percentage.make(value),
  branches: Percentage.make(value),
  functions: Percentage.make(value),
});

/**
 * Gives every coverage metric the same uncovered count.
 *
 * **Example** (Read one count)
 *
 * ```ts
 * import { coverageUncovered } from "./CoverageBaselines.ts"
 *
 * console.log(coverageUncovered(2).lines) // 2
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const coverageUncovered = (count: number): CoverageUncoveredCounts => {
  const decoded = S.Natural.make(count);
  return CoverageUncoveredCounts.make({
    lines: decoded,
    statements: decoded,
    branches: decoded,
    functions: decoded,
  });
};

/**
 * Builds a package baseline without file rows, with every metric at one percentage.
 *
 * **Example** (Build a package row)
 *
 * ```ts
 * import { coveragePackageBaseline } from "./CoverageBaselines.ts"
 *
 * console.log(coveragePackageBaseline("packages/example").path) // "packages/example"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const coveragePackageBaseline: {
  (metric?: number): (path: string) => CoveragePackageBaseline;
  (path: string, metric?: number): CoveragePackageBaseline;
} = dual(
  (args) => P.isString(args[0]),
  (path: string, metric = 50): CoveragePackageBaseline =>
    CoveragePackageBaseline.make({
      path,
      ...coveragePercentages(metric),
      uncovered: coverageUncovered(0),
      files: {},
    })
);

/**
 * Builds a file baseline with every metric at one percentage and one uncovered count.
 *
 * **Example** (Build a file row)
 *
 * ```ts
 * import { coverageFileBaseline } from "./CoverageBaselines.ts"
 *
 * console.log(coverageFileBaseline(75, 1).uncovered.lines) // 1
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const coverageFileBaseline: {
  (uncovered: number): (metric: number) => CoverageFileBaseline;
  (metric: number, uncovered: number): CoverageFileBaseline;
} = dual(
  2,
  (metric: number, uncovered: number): CoverageFileBaseline =>
    CoverageFileBaseline.make({
      ...coveragePercentages(metric),
      uncovered: coverageUncovered(uncovered),
    })
);

/**
 * Renders one row of a Vitest coverage summary with the same numbers for every metric.
 *
 * **Example** (Read a summary row)
 *
 * ```ts
 * import { vitestCoverageMetrics } from "./CoverageBaselines.ts"
 *
 * console.log(vitestCoverageMetrics(4, 3, 75).lines.covered) // 3
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const vitestCoverageMetrics: {
  (covered: number, pct: number | "Unknown"): (total: number) => VitestCoverageMetrics;
  (total: number, covered: number, pct: number | "Unknown"): VitestCoverageMetrics;
} = dual(3, (total: number, covered: number, pct: number | "Unknown"): VitestCoverageMetrics => {
  const metric = { total, covered, skipped: 0, pct };
  return { lines: metric, statements: metric, branches: metric, functions: metric };
});

/**
 * The schema-v2 baseline of one package, `@beep/existing`, that the coverage cases extend.
 *
 * **Example** (Read the schema version)
 *
 * ```ts
 * import { coverageRegressionBaseline } from "./CoverageBaselines.ts"
 *
 * console.log(coverageRegressionBaseline.schema_version) // 2
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const coverageRegressionBaseline = CoverageRegressionBaseline.make({
  schema_version: 2,
  generated_at: "2026-07-06T00:00:00.000Z",
  git_sha: "test-sha",
  command: "bun run coverage:baseline:write",
  epsilon: 0.001,
  minimum: coveragePercentages(0),
  exemptions: {},
  follow_ups: {},
  packages: {
    "@beep/existing": coveragePackageBaseline("packages/existing"),
  },
});
