/**
 * Deterministic package partitions for the hosted Lint, Test Unit and Test Integration lanes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { A, Str } from "@beep/utils";
import { constant, dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Ci/CiLanePartitions");

/**
 * Repository-relative path to the committed CI lane partition table.
 *
 * **Example** (Show the repair target)
 *
 * ```ts
 * import { CI_LANE_PARTITION_TABLE_PATH } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_LANE_PARTITION_TABLE_PATH)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_LANE_PARTITION_TABLE_PATH = "packages/tooling/tool/cli/src/commands/Ci/CiLanePartitions.ts";

/**
 * **Example** (Recognize a partitioned lane)
 *
 * ```ts
 * import { PartitionedCiLane } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(PartitionedCiLane.is.lint("lint"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PartitionedCiLane = LiteralKit(["lint", "test-unit", "test-integration"]).pipe(
  $I.annoteSchema("PartitionedCiLane", {
    description: "CI lane whose executable package tasks have deterministic hosted partitions.",
  })
);

/**
 * **Example** (Type a partitioned lane)
 *
 * ```ts
 * import type { PartitionedCiLane } from "@beep/repo-cli/commands/Ci"
 *
 * const lane: PartitionedCiLane = "lint"
 * console.log(lane)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PartitionedCiLane = typeof PartitionedCiLane.Type;

/**
 * **Details**
 *
 * `repo-cli-1` to `repo-cli-17` run Vitest shards of `@beep/repo-cli#test`.
 * `int-rest` is the integration catch-all bin and every other partition is a
 * package bin.
 *
 * **Example** (Recognize a lint partition)
 *
 * ```ts
 * import { CiLanePartitionId } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiLanePartitionId.is["lint-a"]("lint-a"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiLanePartitionId = LiteralKit([
  "lint-a",
  "lint-b",
  "repo-cli-1",
  "repo-cli-2",
  "repo-cli-3",
  "repo-cli-4",
  "repo-cli-5",
  "repo-cli-6",
  "repo-cli-7",
  "repo-cli-8",
  "repo-cli-9",
  "repo-cli-10",
  "repo-cli-11",
  "repo-cli-12",
  "repo-cli-13",
  "repo-cli-14",
  "repo-cli-15",
  "repo-cli-16",
  "repo-cli-17",
  "law-practice",
  "unit-a",
  "unit-b",
  "unit-c",
  "unit-d",
  "unit-e",
  "unit-f",
  "unit-g",
  "unit-h",
  "unit-i",
  "unit-j",
  "unit-k",
  "unit-l",
  "unit-m",
  "unit-n",
  "unit-o",
  "unit-p",
  "int-rest",
]).pipe(
  $I.annoteSchema("CiLanePartitionId", {
    description: "Stable identifier for one hosted Lint, Test Unit or Test Integration partition.",
  })
);

/**
 * **Example** (Type a unit partition)
 *
 * ```ts
 * import type { CiLanePartitionId } from "@beep/repo-cli/commands/Ci"
 *
 * const partition: CiLanePartitionId = "unit-a"
 * console.log(partition)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiLanePartitionId = typeof CiLanePartitionId.Type;

/**
 * **Details**
 *
 * Vitest hashes each spec path and slices the sorted list into `total`
 * contiguous ranges, so the split is deterministic per file set. `index` is
 * one-based and never exceeds `total`; `total` is at least two because a
 * single-shard partition is just an unsharded bin.
 *
 * **Example** (Describe the first of two halves)
 *
 * ```ts
 * import { CiLanePartitionShard } from "@beep/repo-cli/commands/Ci"
 *
 * const shard = CiLanePartitionShard.make({ index: 1, total: 2 })
 * console.log(`--shard=${shard.index}/${shard.total}`)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLanePartitionShard extends S.Opaque<CiLanePartitionShard, { readonly brand: unique symbol }>()(
  S.Struct({
    index: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    total: S.Int.check(S.isGreaterThanOrEqualTo(2)),
  })
    .check(
      S.makeFilter(
        (shard: { readonly index: number; readonly total: number }) => shard.index <= shard.total,
        $I.annote("CiLanePartitionShardIndexBoundCheck", {
          title: "CI Lane Partition Shard Index Bound",
          description: "Checks that a Vitest shard index never exceeds its shard total.",
          message: "Shard index must not exceed the shard total.",
        })
      )
    )
    .pipe(
      $I.annoteSchema("CiLanePartitionShard", {
        description: "One-based Vitest --shard slice (index/total) forwarded by a sharded CI lane partition.",
      })
    )
) {}

/**
 * **Details**
 *
 * A partition that carries `shard` runs a Vitest slice of its single package
 * instead of the whole task; sibling partitions with the same package and
 * total together cover every file once.
 * `startFirst` names the packages a Test Unit bin starts before the rest,
 * heaviest first ({@link ciLaneStartOrder}); it is a scheduling input, unlike
 * the weight.
 *
 * **Example** (Inspect a partition)
 *
 * ```ts
 * import { CI_LANE_PARTITIONS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_LANE_PARTITIONS[0]?.id)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLanePartition extends S.Opaque<CiLanePartition, { readonly brand: unique symbol }>()(
  S.Struct({
    id: CiLanePartitionId,
    lane: PartitionedCiLane,
    packages: S.Array(S.String),
    weightSeconds: S.Finite,
    shard: S.optionalKey(CiLanePartitionShard),
    startFirst: S.String.pipe(S.Array, S.optionalKey),
  }).pipe(
    $I.annoteSchema("CiLanePartition", {
      description: "Schema-backed package assignment and measured p95 weight for one CI lane partition.",
    })
  )
) {}

/**
 * Name the leg that runs these partitions.
 *
 * **Example** (Name a leg)
 *
 * ```ts
 * import { ciPushLegId } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciPushLegId(["repo-cli-2", "repo-cli-7"])) // "repo-cli-2+repo-cli-7"
 * ```
 *
 * @param partitions - The leg's partitions in run order.
 * @returns Their ids joined by `+`.
 * @category utilities
 * @since 0.0.0
 */
export const ciPushLegId = (partitions: A.NonEmptyReadonlyArray<CiLanePartitionId>): string => A.join(partitions, "+");

/**
 * Read the partition ids a leg id names, in run order.
 *
 * **Example** (Split a leg id)
 *
 * ```ts
 * import { ciPushLegPartitionIds } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciPushLegPartitionIds("repo-cli-1+repo-cli-6")) // ["repo-cli-1", "repo-cli-6"]
 * console.log(ciPushLegPartitionIds("unit-a")) // ["unit-a"]
 * ```
 *
 * @param id - A leg id, or a partition id (a one-partition leg).
 * @returns The ids it joins.
 * @category utilities
 * @since 0.0.0
 */
export const ciPushLegPartitionIds = (id: string): ReadonlyArray<string> => Str.split(id, "+");

/**
 * Deterministic Lint and Test Unit package partitions.
 *
 * **Details**
 *
 * Lint bins come from measured p95 package-task weights: candidates ordered
 * by descending p95 weight with task id as the stable tie-break, each assigned
 * to the currently lightest bin. Test Unit isolates `@beep/repo-cli` (seventeen
 * Vitest `--shard` slices, `packages/tooling/tool/cli/vitest.shards.json`),
 * run on three Vitest workers; a sharded weight is the shard's planned file
 * time. The unit bins share every other package by its mean Vitest seconds
 * in PR runs 51704780716 and 51707982968. `beep ci partitions rebalance --write --run <id>`
 * refreshes the plans and prints the bin repack; `--check` fails when a weight
 * drifts from its plan or a partition exceeds its budget. The weights are
 * evidence, not runtime scheduling inputs; a bin's `startFirst` list is the one
 * scheduling input, the order its heaviest packages start in.
 * A package the table does not name is placed by `ciLaneDefaultPlacements`, so
 * a new workspace needs no edit here; add it explicitly only when rebalancing.
 *
 * **Example** (List the hosted partitions)
 *
 * ```ts
 * import { CI_LANE_PARTITIONS } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 *
 * console.log(A.map(CI_LANE_PARTITIONS, (partition) => partition.id))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
// decision: unit-bins-lpt
export const CI_LANE_PARTITIONS: ReadonlyArray<CiLanePartition> = [
  CiLanePartition.make({
    id: "lint-a",
    lane: "lint",
    weightSeconds: 1132,
    packages: [
      "@beep/repo-cli",
      "@beep/occt",
      "@beep/pdf-tools",
      "@beep/technical-drawing",
      "@beep/types",
      "@beep/colors",
      "@beep/obs",
      "@beep/utils",
      "@beep/agents-client",
      "@beep/agents-server",
      "@beep/agents-use-cases",
      "@beep/ai-sync",
      "@beep/api-transport",
      "@beep/architecture-lab-config",
      "@beep/architecture-lab-proof",
      "@beep/architecture-lab-use-cases",
      "@beep/codegen-kit",
      "@beep/db-admin",
      "@beep/doc-text",
      "@beep/dock",
      "@beep/documents-server",
      "@beep/documents-use-cases",
      "@beep/duckdb",
      "@beep/editor",
      "@beep/epistemic-client",
      "@beep/epistemic-domain",
      "@beep/execution-authority-domain",
      "@beep/epistemic-tables",
      "@beep/execution-authority-tables",
      "@beep/epistemic-use-cases",
      "@beep/execution-authority-use-cases",
      "@beep/file-processing",
      "@beep/gov-legal-mcp",
      "@beep/graph-3d",
      "@beep/identity",
      "@beep/law-practice-server",
      "@beep/lexical-schema",
      "@beep/m365-mcp",
      "@beep/mcp-kit",
      "@beep/n3",
      "@beep/observability",
      "@beep/onepassword-cli",
      "@beep/ontology-domain",
      "@beep/ontology",
      "@beep/oxigraph",
      "@beep/pglite",
      "@beep/postgres",
      "@beep/pretext",
      "@beep/qa-capture",
      "@beep/repo-ai-metrics",
      "@beep/repo-docgen",
      "@beep/runpod",
      "@beep/semantic-web",
      "@beep/shared-tables",
      "@beep/skill-contract",
      "@beep/tailscale",
      "@beep/ui",
      "@beep/uspto",
      "@beep/workspace-server",
      "@beep/workspace-use-cases",
      "@beep/architecture-lab-tables",
      "@beep/law-practice-tables",
      "@beep/ontology-client",
      "@beep/shacl",
      "@beep/schema",
      "@beep/professional-desktop",
      "@beep/freshbooks",
      "@beep/xstate",
      "@beep/tesseract",
    ],
  }),
  CiLanePartition.make({
    id: "lint-b",
    lane: "lint",
    weightSeconds: 1134,
    packages: [
      "@beep/fc-runs",
      "@beep/box-provisioning",
      "@beep/html",
      "@beep/ontology-server",
      "@beep/test-runner",
      "@beep/test-utils",
      "@beep/acp",
      "@beep/agents-domain",
      "@beep/agents-tables",
      "@beep/ai-provider-cli",
      "@beep/anthropic",
      "@beep/architecture-lab-client",
      "@beep/architecture-lab-domain",
      "@beep/architecture-lab-server",
      "@beep/box",
      "@beep/chalk",
      "@beep/cosmos",
      "@beep/discord",
      "@beep/dock-react",
      "@beep/documents-domain",
      "@beep/documents-tables",
      "@beep/ecfr",
      "@beep/effect-drizzle",
      "@beep/execution-authority-config",
      "@beep/epistemic-server",
      "@beep/execution-authority-server",
      "@beep/epistemic-ui",
      "@beep/exiftool",
      "@beep/ffmpeg",
      "@beep/govinfo",
      "@beep/hubspot",
      "@beep/law-practice-domain",
      "@beep/law-practice-use-cases",
      "@beep/lint-rules",
      "@beep/m365",
      "@beep/md",
      "@beep/oip-web",
      "@beep/ontology-config",
      "@beep/ontology-use-cases",
      "@beep/openai-compat",
      "@beep/openclaw",
      "@beep/pandoc-ast",
      "@beep/phoenix",
      "@beep/practice-kg-mcp",
      "@beep/docket-intake",
      "@beep/rdf",
      "@beep/repo-configs",
      "@beep/repo-utils",
      "@beep/sanity",
      "@beep/shared-domain",
      "@beep/shared-use-cases",
      "@beep/text",
      "@beep/tika",
      "@beep/uspto-mcp",
      "@beep/workspace-domain",
      "@beep/workspace-tables",
      "@beep/architecture-lab-ui",
      "@beep/libpff",
      "@beep/rdf-canonize",
      "@beep/ontology-ui",
      "@beep/data",
      "@beep/poppler",
    ],
  }),
  CiLanePartition.make({
    id: "repo-cli-1",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 1, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-2",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 2, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-3",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 3, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-4",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 4, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-5",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 5, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-6",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 6, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-7",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 7, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-8",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 8, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-9",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 9, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-10",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 10, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-11",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 11, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-12",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 12, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-13",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 13, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-14",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 14, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-15",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 15, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-16",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 16, total: 17 }),
  }),
  CiLanePartition.make({
    id: "repo-cli-17",
    lane: "test-unit",
    weightSeconds: 146,
    packages: ["@beep/repo-cli"],
    shard: CiLanePartitionShard.make({ index: 17, total: 17 }),
  }),
  CiLanePartition.make({
    id: "law-practice",
    lane: "test-unit",
    weightSeconds: 118,
    packages: ["@beep/law-practice-server"],
  }),
  CiLanePartition.make({
    id: "unit-a",
    lane: "test-unit",
    weightSeconds: 244,
    startFirst: ["@beep/repo-ai-metrics"],
    packages: ["@beep/repo-ai-metrics"],
  }),
  CiLanePartition.make({
    id: "unit-b",
    lane: "test-unit",
    weightSeconds: 200,
    startFirst: ["@beep/professional-desktop"],
    packages: ["@beep/professional-desktop"],
  }),
  CiLanePartition.make({
    id: "unit-c",
    lane: "test-unit",
    weightSeconds: 157,
    startFirst: ["@beep/repo-workspaces"],
    packages: ["@beep/repo-workspaces"],
  }),
  CiLanePartition.make({
    id: "unit-d",
    lane: "test-unit",
    weightSeconds: 276,
    startFirst: ["@beep/repo-cli-kit", "@beep/markdown"],
    packages: ["@beep/markdown", "@beep/repo-cli-kit"],
  }),
  CiLanePartition.make({
    id: "unit-e",
    lane: "test-unit",
    weightSeconds: 235,
    startFirst: ["@beep/editor", "@beep/practice-kg-mcp", "@beep/html"],
    packages: [
      "@beep/architecture-lab-server",
      "@beep/chalk",
      "@beep/editor",
      "@beep/epistemic-ui",
      "@beep/github-commands",
      "@beep/github-reporting",
      "@beep/html",
      "@beep/libpff",
      "@beep/npm-spec",
      "@beep/openai-compat",
      "@beep/practice-gateway",
      "@beep/practice-kg-mcp",
      "@beep/sqlite",
      "@beep/tailscale",
      "@beep/types",
      "@beep/workspace-server",
    ],
  }),
  CiLanePartition.make({
    id: "unit-f",
    lane: "test-unit",
    weightSeconds: 285,
    startFirst: ["@beep/annotation", "@beep/duckdb", "@beep/github"],
    packages: [
      "@beep/ai-provider-cli",
      "@beep/annotation",
      "@beep/architecture-lab-proof",
      "@beep/beep-effect-web",
      "@beep/duckdb",
      "@beep/execution-authority-domain",
      "@beep/fc-runs",
      "@beep/git",
      "@beep/github",
      "@beep/mcp-kit",
      "@beep/onepassword-cli",
      "@beep/repo-utils",
      "@beep/shared-domain",
      "@beep/test-throw",
      "@beep/text",
      "@beep/uspto",
    ],
  }),
  CiLanePartition.make({
    id: "unit-g",
    lane: "test-unit",
    weightSeconds: 308,
    startFirst: ["@beep/documents-server"],
    packages: [
      "@beep/agents-client",
      "@beep/agents-use-cases",
      "@beep/alchemy-vercel",
      "@beep/architecture-lab-tables",
      "@beep/architecture-lab-use-cases",
      "@beep/box",
      "@beep/commands",
      "@beep/contract-kit",
      "@beep/cosmos",
      "@beep/dock-react",
      "@beep/documents-server",
      "@beep/documents-tables",
      "@beep/epistemic-tables",
      "@beep/execution-authority-tables",
      "@beep/execution-authority-use-cases",
      "@beep/file-processing",
      "@beep/infra-github",
      "@beep/jsonl",
      "@beep/lint-rules",
      "@beep/m365",
      "@beep/openclaw",
      "@beep/party-use-cases",
      "@beep/repo-configs",
      "@beep/sbom",
      "@beep/tika",
      "@beep/uspto-mcp",
      "@beep/workspace-tables",
    ],
  }),
  CiLanePartition.make({
    id: "unit-h",
    lane: "test-unit",
    weightSeconds: 238,
    startFirst: ["@beep/infra-cost-controls", "@beep/toml", "@beep/ontology-client"],
    packages: [
      "@beep/acp",
      "@beep/codegen-kit",
      "@beep/ffmpeg",
      "@beep/freshbooks",
      "@beep/infra-ci-runners",
      "@beep/infra-cost-controls",
      "@beep/infra-turbo-cache",
      "@beep/ontology-client",
      "@beep/ontology-config",
      "@beep/palantiri",
      "@beep/party-domain",
      "@beep/pdf-tools",
      "@beep/practice-claude-mod",
      "@beep/toml",
      "@beep/windows-secrets",
      "@beep/workspace-use-cases",
    ],
  }),
  CiLanePartition.make({
    id: "unit-i",
    lane: "test-unit",
    weightSeconds: 240,
    startFirst: ["@beep/glob", "@beep/documents-use-cases", "@beep/repo-docgen"],
    packages: [
      "@beep/documents-use-cases",
      "@beep/gate-report",
      "@beep/github-actions",
      "@beep/glob",
      "@beep/law-practice-tables",
      "@beep/managed-section",
      "@beep/n3",
      "@beep/obs",
      "@beep/ontology-ui",
      "@beep/pretext",
      "@beep/repo-docgen",
      "@beep/repo-tsconfig",
      "@beep/runtime-env",
      "@beep/schema",
      "@beep/shared-tables",
      "@beep/shared-use-cases",
    ],
  }),
  CiLanePartition.make({
    id: "unit-j",
    lane: "test-unit",
    weightSeconds: 291,
    startFirst: ["@beep/doc-text", "@beep/test-utils"],
    packages: [
      "@beep/agents-domain",
      "@beep/doc-text",
      "@beep/execution-authority-server",
      "@beep/graph-3d",
      "@beep/m365-mcp",
      "@beep/memfs",
      "@beep/party-server",
      "@beep/postgres",
      "@beep/practice-identify",
      "@beep/practice-review-hub",
      "@beep/practice-setup",
      "@beep/public-site",
      "@beep/qa-capture",
      "@beep/rdf-canonize",
      "@beep/skill-contract",
      "@beep/test-utils",
    ],
  }),
  CiLanePartition.make({
    id: "unit-k",
    lane: "test-unit",
    weightSeconds: 275,
    startFirst: ["@beep/md", "@beep/agent-memory-store"],
    packages: [
      "@beep/agent-memory-store",
      "@beep/ai-sync",
      "@beep/anthropic",
      "@beep/api-transport",
      "@beep/data",
      "@beep/md",
      "@beep/oxigraph",
      "@beep/poppler",
      "@beep/workspace-domain",
    ],
  }),
  CiLanePartition.make({
    id: "unit-l",
    lane: "test-unit",
    weightSeconds: 237,
    startFirst: ["@beep/epistemic-server", "@beep/epistemics", "@beep/xlsx"],
    packages: [
      "@beep/alchemy-aws-extras",
      "@beep/architecture-lab-domain",
      "@beep/csv",
      "@beep/discord",
      "@beep/dock",
      "@beep/epistemic-server",
      "@beep/epistemic-use-cases",
      "@beep/epistemics",
      "@beep/hubspot",
      "@beep/infra-hosts",
      "@beep/observability",
      "@beep/practice-mail-tagging",
      "@beep/repo-gate-run",
      "@beep/runpod",
      "@beep/tesseract",
      "@beep/xlsx",
    ],
  }),
  CiLanePartition.make({
    id: "unit-m",
    lane: "test-unit",
    weightSeconds: 236,
    startFirst: ["@beep/alchemy-postgres", "@beep/rdf", "@beep/ontology-server"],
    packages: [
      "@beep/alchemy-postgres",
      "@beep/architecture-lab-client",
      "@beep/architecture-lab-config",
      "@beep/architecture-lab-ui",
      "@beep/exiftool",
      "@beep/gov-legal-mcp",
      "@beep/jsonc",
      "@beep/law-practice-domain",
      "@beep/law-practice-use-cases",
      "@beep/ontology",
      "@beep/ontology-server",
      "@beep/pglite",
      "@beep/rdf",
      "@beep/repo-gate-vitest",
      "@beep/sanity",
    ],
  }),
  CiLanePartition.make({
    id: "unit-n",
    lane: "test-unit",
    weightSeconds: 278,
    startFirst: ["@beep/db-admin", "@beep/yaml", "@beep/lockfiles"],
    packages: [
      "@beep/agents-server",
      "@beep/alchemy-github-runners",
      "@beep/colors",
      "@beep/db-admin",
      "@beep/execution-authority-config",
      "@beep/govinfo",
      "@beep/lexical-schema",
      "@beep/lockfiles",
      "@beep/ontology-domain",
      "@beep/ontology-use-cases",
      "@beep/semantic-web",
      "@beep/shacl",
      "@beep/test-runner",
      "@beep/utils",
      "@beep/yaml",
    ],
  }),
  CiLanePartition.make({
    id: "unit-o",
    lane: "test-unit",
    weightSeconds: 237,
    startFirst: ["@beep/technical-drawing", "@beep/cli-kit", "@beep/playwright"],
    packages: [
      "@beep/box-provisioning",
      "@beep/cli-kit",
      "@beep/config-file",
      "@beep/documents-domain",
      "@beep/epistemic-client",
      "@beep/epistemic-domain",
      "@beep/github-references",
      "@beep/phoenix",
      "@beep/playwright",
      "@beep/practice-m365-contacts",
      "@beep/repo-gate-record",
      "@beep/technical-drawing",
      "@beep/tsconfig",
      "@beep/walker",
      "@beep/xdg",
    ],
  }),
  CiLanePartition.make({
    id: "unit-p",
    lane: "test-unit",
    weightSeconds: 237,
    startFirst: ["@beep/oip-web", "@beep/occt", "@beep/identity"],
    packages: [
      "@beep/agents-tables",
      "@beep/docket-intake",
      "@beep/ecfr",
      "@beep/effect-drizzle",
      "@beep/firecrawl",
      "@beep/identity",
      "@beep/mcpb-kit",
      "@beep/occt",
      "@beep/oip-web",
      "@beep/package-json",
      "@beep/pandoc-ast",
      "@beep/semver",
      "@beep/spdx",
      "@beep/ui",
      "@beep/xstate",
    ],
  }),
  CiLanePartition.make({
    id: "int-rest",
    lane: "test-integration",
    weightSeconds: 60,
    packages: [],
  }),
];

/**
 * Order a partition's items so its `startFirst` packages lead, in their listed order.
 *
 * **Details**
 *
 * A Test Unit bin runs three package steps at a time in list order, so a long
 * package that starts late runs alone at the end. On main run 42677073526
 * unit-b's 309 s package started 162 s in and the bin body, two at a time then,
 * took 471 s, against 265 to 448 s for siblings of the same serial sum. Starting
 * the heaviest packages first keeps a body near the larger of its heaviest
 * package and a third of its serial sum. Items the list does not name follow in their given order.
 *
 * **Example** (Lead with the heaviest package)
 *
 * ```ts
 * import { ciLaneStartOrder } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciLaneStartOrder(["a", "b", "c"], ["c"], (name) => name)) // ["c", "a", "b"]
 * ```
 *
 * @param items - The partition's runnable items in their default order.
 * @param startFirst - Package names to start first, in start order.
 * @param nameOf - The package name of one item.
 * @returns The items with the named packages leading.
 * @category utilities
 * @since 0.0.0
 */
export const ciLaneStartOrder: {
  <Item>(
    items: ReadonlyArray<Item>,
    startFirst: ReadonlyArray<string>,
    nameOf: (item: Item) => string
  ): ReadonlyArray<Item>;
  <Item>(
    startFirst: ReadonlyArray<string>,
    nameOf: (item: Item) => string
  ): (items: ReadonlyArray<Item>) => ReadonlyArray<Item>;
} = dual(
  3,
  <Item>(
    items: ReadonlyArray<Item>,
    startFirst: ReadonlyArray<string>,
    nameOf: (item: Item) => string
  ): ReadonlyArray<Item> =>
    A.sort(
      items,
      Order.mapInput(Order.Number, (item: Item) =>
        O.getOrElse(
          A.findFirstIndex(startFirst, (name) => name === nameOf(item)),
          () => A.length(startFirst)
        )
      )
    )
);

/**
 * Default placement for one executable package the curated table does not name.
 *
 * **Example** (Describe a default placement)
 *
 * ```ts
 * import { CiLaneDefaultPlacement } from "@beep/repo-cli/commands/Ci"
 *
 * const placement = CiLaneDefaultPlacement.make({ packageName: "@beep/new-package", partition: "lint-a" })
 * console.log(placement.partition)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLaneDefaultPlacement extends S.Opaque<CiLaneDefaultPlacement, { readonly brand: unique symbol }>()(
  S.Struct({
    packageName: S.String,
    partition: CiLanePartitionId,
  }).pipe(
    $I.annoteSchema("CiLaneDefaultPlacement", {
      description: "Name-derived partition assigned to an executable package absent from the curated table.",
    })
  )
) {}

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

// decision: stable-placement-hash
const stablePackageNameHash = (packageName: string): number =>
  A.reduce(
    A.makeBy(Str.length(packageName), (index) => O.getOrElse(Str.charCodeAt(index)(packageName), constant(Number.NaN))),
    FNV_OFFSET_BASIS,
    (hash, codeUnit) => Math.imul(hash ^ codeUnit, FNV_PRIME) >>> 0
  );

const partitionIdOrder: Order.Order<CiLanePartition> = Order.mapInput(Order.String, (partition) => partition.id);

/**
 * Derive the default partition of every executable package the lane's curated bins do not name.
 *
 * **Details**
 *
 * The curated table stays the measured LPT placement. A package it does not
 * name (a freshly created workspace) lands in one of the lane's unsharded bins,
 * chosen by an FNV-1a hash of its name over the bins in id order. The choice
 * depends only on the package name and the lane's bin ids, so adding another
 * package never moves an existing one. A lane without an unsharded bin yields
 * no placement, and the coverage proof then fails closed.
 *
 * **Example** (Place an unlisted package)
 *
 * ```ts
 * import { CI_LANE_PARTITIONS, ciLaneDefaultPlacements } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 *
 * const lintBins = A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === "lint")
 * console.log(ciLaneDefaultPlacements(lintBins, ["@beep/new-package"]))
 * ```
 *
 * @param lanePartitions - Curated partitions of one lane.
 * @param taskPackageNames - Every package with an executable task in that lane.
 * @returns One placement per unlisted package, ordered by package name.
 * @category utilities
 * @since 0.0.0
 */
export const ciLaneDefaultPlacements: {
  (
    lanePartitions: ReadonlyArray<CiLanePartition>,
    taskPackageNames: ReadonlyArray<string>
  ): ReadonlyArray<CiLaneDefaultPlacement>;
  (
    taskPackageNames: ReadonlyArray<string>
  ): (lanePartitions: ReadonlyArray<CiLanePartition>) => ReadonlyArray<CiLaneDefaultPlacement>;
} = dual(
  2,
  (
    lanePartitions: ReadonlyArray<CiLanePartition>,
    taskPackageNames: ReadonlyArray<string>
  ): ReadonlyArray<CiLaneDefaultPlacement> => {
    const assigned = HashSet.fromIterable(A.flatMap(lanePartitions, (partition) => partition.packages));
    const bins = pipe(
      lanePartitions,
      A.filter((partition) => P.isUndefined(partition.shard)),
      A.sort(partitionIdOrder)
    );

    return pipe(
      taskPackageNames,
      A.dedupe,
      A.filter((packageName) => !HashSet.has(assigned, packageName)),
      A.sort(Order.String),
      A.map((packageName) =>
        pipe(
          A.get(bins, stablePackageNameHash(packageName) % Math.max(A.length(bins), 1)),
          O.map((bin) => CiLaneDefaultPlacement.make({ packageName, partition: bin.id }))
        )
      ),
      A.getSomes
    );
  }
);

/**
 * Extend a lane's curated partitions with the default placement of every unlisted executable package.
 *
 * **Example** (Resolve the effective lint bins)
 *
 * ```ts
 * import { CI_LANE_PARTITIONS, withCiLaneDefaultPlacements } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 *
 * const lintBins = A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === "lint")
 * const effective = withCiLaneDefaultPlacements(lintBins, ["@beep/new-package"])
 * console.log(A.some(effective, (partition) => A.contains(partition.packages, "@beep/new-package")))
 * ```
 *
 * @param lanePartitions - Curated partitions of one lane.
 * @param taskPackageNames - Every package with an executable task in that lane.
 * @returns The same partitions, with default-placed packages appended to their bins.
 * @category utilities
 * @since 0.0.0
 */
export const withCiLaneDefaultPlacements: {
  (
    lanePartitions: ReadonlyArray<CiLanePartition>,
    taskPackageNames: ReadonlyArray<string>
  ): ReadonlyArray<CiLanePartition>;
  (
    taskPackageNames: ReadonlyArray<string>
  ): (lanePartitions: ReadonlyArray<CiLanePartition>) => ReadonlyArray<CiLanePartition>;
} = dual(
  2,
  (
    lanePartitions: ReadonlyArray<CiLanePartition>,
    taskPackageNames: ReadonlyArray<string>
  ): ReadonlyArray<CiLanePartition> => {
    const placements = ciLaneDefaultPlacements(lanePartitions, taskPackageNames);

    return A.isReadonlyArrayEmpty(placements)
      ? lanePartitions
      : A.map(lanePartitions, (partition) =>
          CiLanePartition.make({
            ...partition,
            packages: A.appendAll(
              partition.packages,
              pipe(
                placements,
                A.filter((placement) => placement.partition === partition.id),
                A.map((placement) => placement.packageName)
              )
            ),
          })
        );
  }
);
