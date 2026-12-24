import { GlobString } from "@beep/glob/GlobString";
import { PosixPath } from "@beep/schema/PosixPath";
import { A, Str } from "@beep/utils";
import {
  AuthoredReferenceSurface,
  DerivedRebuildSurface,
  GeneratedInventorySurface,
  HistoricalRecordSurface,
  IdentitySegmentSurface,
  OwnedTreeSurface,
  RegistrationOperation,
  RegistrationPlan,
  RegistrationSurface,
  RuntimeArtifactSurface,
  WorkspaceLiteralSurface,
} from "./RegistrationGeometry.schemas.ts";
import type { RegistrationTarget } from "./RegistrationGeometry.schemas.ts";

const agentDocs = "!(AGENTS|CLAUDE|GEMINI|SKILL)";
const toolYaml =
  "!(Chart|Pulumi|Pulumi.*|compose|compose.*|docker-compose|docker-compose.*|kustomization|lefthook|pnpm-workspace)";
const toolJson =
  "!(*.conf|*.config|biome|components|deno|docgen|jsconfig*|knip|lerna|nx|package|renovate|syncpack|tsconfig*|turbo|vercel|wrangler)";
const recordFilesUnder = (tree: string): ReadonlyArray<string> => [
  `${tree}/**/*.tsv`,
  `${tree}/**/${agentDocs}.md`,
  `${tree}/**/${toolYaml}.{yaml,yml}`,
  `${tree}/**/${toolJson}.json`,
];

const wholeTree = (tree: string): ReadonlyArray<string> => [`${tree}/**`, `${tree}/**/.*`, `${tree}/**/.*/**`];

const HISTORICAL_RECORD_GLOBS = A.map(
  [
    ...wholeTree("goals"),
    ...wholeTree("research"),
    "explorations/INBOX.md",
    ...recordFilesUnder("explorations/!(_template)"),
    ...recordFilesUnder("docs/reports"),
    "docs/history/*.json",
    "standards/architecture/DECISIONS.md",
    "standards/changesets.retired-packages.json",
  ],
  (value) => GlobString.make(value)
);

const slugOf = (packageName: string): string => Str.replace("@beep/", Str.empty)(packageName);

/**
 * Instantiate the closed P1 registration surface set for one package target.
 *
 * **Details**
 *
 * The result is pure and deterministic.
 *
 * **Gotchas**
 *
 * - The `historical-records` surface lists dated records: they say what was true when they
 *   were written, so a deleted package named there is evidence, never residue, and is never
 *   rewritten. The doctor's authored-references skip reads the same globs, so a path has one
 *   reading.
 * - `goals/` and `research/` count as whole trees, because the dependents scan reads their
 *   code. Under `explorations/` and `docs/reports` only prose and data files are records.
 * - Everything else stays live: the architecture chapters and glossary, the other `standards/`
 *   files, the guides directly under `explorations/` and its packet template,
 *   other file types, dot entries, agent instructions, and the JSON and
 *   YAML names that tools load.
 *
 * **Example** (List surface ids for a package)
 *
 * ```ts
 * import * as A from "effect/Array"
 * import { RegistrationTarget, surfacesForTarget } from "@beep/repo-cli/test/DeletePackage"
 * import { PosixPath } from "@beep/schema/PosixPath"
 *
 * const target = RegistrationTarget.make({
 *   packageName: "@beep/demo",
 *   packagePath: PosixPath.make("packages/demo"),
 *   private: true
 * })
 *
 * console.log(A.map(surfacesForTarget(target), (surface) => surface.id))
 * ```
 *
 * @param target - Package whose registration surfaces are declared.
 * @returns Every surface the package occupies, in a stable declaration order.
 * @category constructors
 * @since 0.0.0
 */
export const surfacesForTarget = (target: RegistrationTarget): ReadonlyArray<RegistrationSurface> => {
  const slug = slugOf(target.packageName);
  const packagePath = PosixPath.make(target.packagePath);
  const packageNeedles = [target.packageName, target.packagePath, `$${Str.pascalCase(slug)}Id`];

  return [
    OwnedTreeSurface.make({
      id: "owned-tree",
      root: packagePath,
      artifacts: A.map([".beep", ".turbo", "dist", "coverage", "node_modules", "docs", ".next"], (artifact) =>
        GlobString.make(`${target.packagePath}/${artifact}/**`)
      ),
    }),
    WorkspaceLiteralSurface.make({
      id: "workspace-literal",
      file: PosixPath.make("package.json"),
      workspacePath: packagePath,
    }),
    IdentitySegmentSurface.make({
      id: "identity-segment",
      registryFile: PosixPath.make("packages/foundation/modeling/identity/src/packages.ts"),
      packageName: target.packageName,
      slug,
      accessor: `$${Str.pascalCase(slug)}Id`,
    }),
    DerivedRebuildSurface.make({
      id: "tsconfig-sync",
      writer: "tsconfig-sync",
      outputs: A.map(["tsconfig.json", "tsconfig.packages.json", "syncpack.config.ts"], (value) =>
        PosixPath.make(value)
      ),
    }),
    DerivedRebuildSurface.make({
      id: "lockfile",
      writer: "install",
      outputs: [PosixPath.make("bun.lock")],
    }),
    DerivedRebuildSurface.make({
      id: "fallow-boundaries",
      writer: "fallow-boundaries",
      outputs: A.map(
        ["standards/fallow.boundaries.generated.jsonc", "standards/fallow.boundaries.provenance.jsonc"],
        (value) => PosixPath.make(value)
      ),
    }),
    GeneratedInventorySurface.make({
      id: "coverage-baseline",
      writer: "coverage-baseline-replacement",
      outputs: [PosixPath.make("standards/coverage.regression-baseline.jsonc")],
      membershipKey: target.packageName,
    }),
    GeneratedInventorySurface.make({
      id: "fallow-health-baseline",
      writer: "fallow-boundaries",
      outputs: [PosixPath.make("standards/fallow.health.regression-baseline.jsonc")],
      membershipKey: target.packagePath,
    }),
    GeneratedInventorySurface.make({
      id: "fallow-dead-code-baseline",
      writer: "fallow-boundaries",
      outputs: [PosixPath.make("standards/fallow.dead-code.regression-baseline.jsonc")],
      membershipKey: target.packagePath,
    }),
    GeneratedInventorySurface.make({
      id: "schema-first-inventory",
      writer: "schema-first-inventory",
      outputs: [PosixPath.make("standards/schema-first.inventory.jsonc")],
      membershipKey: target.packagePath,
    }),
    GeneratedInventorySurface.make({
      id: "test-typecheck-baseline",
      writer: "test-typecheck-baseline",
      outputs: [PosixPath.make("standards/test-typecheck.blindspot-baseline.jsonc")],
      membershipKey: target.packageName,
    }),
    AuthoredReferenceSurface.make({
      id: "authored-references",
      files: A.map(
        [
          "package.json",
          "turbo.json",
          "lefthook.yml",
          "biome.jsonc",
          ".github/**/*.yml",
          "goals/**/ops/manifest.json",
          "standards/**/*.jsonc",
        ],
        (value) => GlobString.make(value)
      ),
      needles: packageNeedles,
    }),
    RuntimeArtifactSurface.make({
      id: "runtime-artifacts",
      globs: A.map([`${target.packagePath}/**`, `.beep/ci/**/*${slug}*`, `.beep/ci/**`], (value) =>
        GlobString.make(value)
      ),
    }),
    HistoricalRecordSurface.make({
      id: "historical-records",
      files: HISTORICAL_RECORD_GLOBS,
      needles: packageNeedles,
    }),
  ];
};

const inverseOperation = RegistrationSurface.match({
  "owned-tree": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "remove",
      detail: `remove contained tree ${surface.root} recursively, including ignored artifacts`,
    }),
  "workspace-literal": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "remove",
      detail: `remove exact workspace literal ${surface.workspacePath}; preserve covering globs`,
    }),
  "identity-segment": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "remove",
      detail: `remove compose slug ${surface.slug}, export ${surface.accessor}, aliases, and shape row`,
    }),
  "derived-rebuild": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "rebuild",
      detail: `run reconstructive writer ${surface.writer}`,
    }),
  "generated-inventory": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "rebuild",
      detail: `regenerate every ${surface.writer} output and remove ${surface.membershipKey}`,
    }),
  "authored-reference": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "remove",
      detail: `remove only modeled exact references; refuse unknown hits for ${A.join(surface.needles, ", ")}`,
    }),
  "runtime-artifact": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "remove",
      detail: `purge ${A.length(surface.globs)} runtime artifact glob(s) and invalidate mirrors`,
    }),
  "historical-record": (surface) =>
    RegistrationOperation.make({
      surfaceId: surface.id,
      operation: "preserve",
      detail: `classify and preserve historical evidence in ${A.length(surface.files)} glob(s)`,
    }),
});

/**
 * Builds the delete-direction plan for a target: removals, rebuilds, and
 * preservation steps derived from the same surfaces.
 *
 * **Example** (Plan package deletion)
 *
 * ```ts
 * import * as A from "effect/Array"
 * import { planInverseForTarget, RegistrationTarget } from "@beep/repo-cli/test/DeletePackage"
 * import { PosixPath } from "@beep/schema/PosixPath"
 *
 * const target = RegistrationTarget.make({
 *   packageName: "@beep/demo",
 *   packagePath: PosixPath.make("packages/demo"),
 *   private: true
 * })
 * const plan = planInverseForTarget(target)
 *
 * console.log(A.map(plan.operations, (step) => step.detail))
 * ```
 *
 * @param target - Package whose surfaces are instantiated.
 * @returns A plan with one inverse operation per declared surface, in surface order.
 * @category constructors
 * @since 0.0.0
 */
export const planInverseForTarget = (target: RegistrationTarget): RegistrationPlan =>
  RegistrationPlan.make({
    version: "registration-plan/v1",
    target,
    operations: A.map(surfacesForTarget(target), inverseOperation),
  });
