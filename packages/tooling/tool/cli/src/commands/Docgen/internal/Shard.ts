/**
 * Splits one docgen proof into shards that run on separate machines.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { A, Str } from "@beep/utils";
import * as Config from "effect/Config";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

const $I = $RepoCliId.create("commands/Docgen/internal/Shard");

const ShardNumber = S.Finite.check(S.isInt(), S.isGreaterThan(0));
const ShardNumberFromString = S.FiniteFromString.check(S.isInt(), S.isGreaterThan(0));

/**
 * **Example** (Describe the second of three shards)
 *
 * ```ts import.meta.vitest name="Describe the second of three shards"
 * import { DocgenShard } from "@beep/repo-cli/test/Docgen"
 *
 * const shard = DocgenShard.make({ count: 3, index: 2 })
 * shard.index // => 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocgenShard extends S.Opaque<DocgenShard, { readonly brand: unique symbol }>()(
  S.Struct({
    count: ShardNumber,
    index: ShardNumber,
  }).pipe(
    S.check(
      S.makeFilter(
        (shard: { readonly count: number; readonly index: number }) =>
          shard.index <= shard.count || "the shard index must not exceed the shard count"
      )
    ),
    $I.annoteSchema("DocgenShard", {
      description: "One shard of a docgen proof: its number, counted from one, and how many shards make the whole.",
    })
  )
) {}

/**
 * **Example** (Decode a shard selector)
 *
 * ```ts import.meta.vitest name="Decode a shard selector"
 * import { DocgenShardFromString } from "@beep/repo-cli/test/Docgen"
 * import * as S from "effect/Schema"
 *
 * S.decodeUnknownSync(DocgenShardFromString)("2/3").count // => 3
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const DocgenShardFromString = S.TemplateLiteralParser([ShardNumberFromString, "/", ShardNumberFromString]).pipe(
  S.decodeTo(
    DocgenShard,
    SchemaTransformation.transform({
      decode: ([index, , count]) => ({ count, index }),
      encode: ({ count, index }) => [index, "/", count] as const,
    })
  ),
  $I.annoteSchema("DocgenShardFromString", {
    description: "A docgen shard written as <index>/<count>, for example 2/3.",
  })
);

/**
 * The shard this process runs, from `BEEP_DOCGEN_SHARD`; absent means the whole proof.
 *
 * **Gotchas**
 *
 * A malformed value fails instead of falling back to the whole proof, so a workflow typo cannot
 * pass unnoticed. An empty value counts as absent, so it runs the whole proof and skips nothing.
 *
 * **Example** (Read the shard)
 *
 * ```ts import.meta.vitest name="Read the shard"
 * import { docgenShardConfig } from "@beep/repo-cli/test/Docgen"
 * import * as Config from "effect/Config"
 *
 * Config.isConfig(docgenShardConfig) // => true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const docgenShardConfig = Config.option(Config.schema(DocgenShardFromString, "BEEP_DOCGEN_SHARD"));

/**
 * Render a shard as `<index>/<count>`.
 *
 * **Example** (Render a shard)
 *
 * ```ts import.meta.vitest name="Render a shard"
 * import { DocgenShard, renderDocgenShard } from "@beep/repo-cli/test/Docgen"
 *
 * renderDocgenShard(DocgenShard.make({ count: 3, index: 2 })) // => "2/3"
 * ```
 *
 * @param shard - Shard to render.
 * @returns The selector text.
 * @category formatting
 * @since 0.0.0
 */
export const renderDocgenShard = (shard: DocgenShard): string => `${shard.index}/${shard.count}`;

/**
 * Whether a shard also runs the packages Turbo knows and the assignment does not.
 *
 * **Example** (Find the shard that runs unassigned packages)
 *
 * ```ts import.meta.vitest name="Find the shard that runs unassigned packages"
 * import { DocgenShard, runsUnassignedDocgenPackages } from "@beep/repo-cli/test/Docgen"
 *
 * runsUnassignedDocgenPackages(DocgenShard.make({ count: 3, index: 1 })) // => true
 * ```
 *
 * @param shard - Shard to classify.
 * @returns True for the first shard.
 * @category predicates
 * @since 0.0.0
 */
export const runsUnassignedDocgenPackages = (shard: DocgenShard): boolean => shard.index === 1;

/**
 * Select the packages one shard runs.
 *
 * **Details**
 *
 * Every shard must pass the same package list in the same order. Position modulo the shard count
 * picks the owner, so each package has exactly one.
 *
 * **Example** (Select a shard's packages)
 *
 * ```ts import.meta.vitest name="Select a shard's packages"
 * import { DocgenShard, docgenShardPackages } from "@beep/repo-cli/test/Docgen"
 *
 * const packages = docgenShardPackages(["a", "b", "c", "d"], DocgenShard.make({ count: 3, index: 1 }))
 * packages // => ["a", "d"]
 * ```
 *
 * @param packages - Every package of the proof, in an order all shards share.
 * @param shard - Shard to select for.
 * @returns The packages the shard owns, in the given order.
 * @category filtering
 * @since 0.0.0
 */
// decision: docgen-splits-into-three-shards
export const docgenShardPackages: {
  (shard: DocgenShard): <Package>(packages: ReadonlyArray<Package>) => ReadonlyArray<Package>;
  <Package>(packages: ReadonlyArray<Package>, shard: DocgenShard): ReadonlyArray<Package>;
} = dual(
  2,
  <Package>(packages: ReadonlyArray<Package>, shard: DocgenShard): ReadonlyArray<Package> =>
    A.filter(packages, (_, position) => position % shard.count === shard.index - 1)
);

type DocgenShardTurboSelection = {
  readonly assigned: ReadonlyArray<string>;
  readonly selected: ReadonlyArray<string>;
  readonly shard: DocgenShard;
};

const isTurboFilterArg = Str.startsWith("--filter=");

/**
 * Narrow the Turbo arguments of a whole proof to one shard.
 *
 * **Details**
 *
 * The first shard keeps the original selection and excludes what the other shards own, so a package
 * with a docgen script and no `docgen.json` still runs there. Every other shard names its packages.
 *
 * **Example** (Narrow a full proof)
 *
 * ```ts import.meta.vitest name="Narrow a full proof"
 * import { DocgenShard, docgenShardTurboArgs } from "@beep/repo-cli/test/Docgen"
 *
 * const args = docgenShardTurboArgs(["run", "docgen"], {
 *   assigned: ["a", "b"],
 *   selected: ["b"],
 *   shard: DocgenShard.make({ count: 2, index: 2 })
 * })
 * args // => ["run", "docgen", "--filter=b"]
 * ```
 *
 * @param args - Turbo arguments that select the whole proof.
 * @param selection - Every assigned package name, the names this shard runs, and the shard.
 * @returns Turbo arguments that select only this shard's work.
 * @category filtering
 * @since 0.0.0
 */
// decision: docgen-splits-into-three-shards
export const docgenShardTurboArgs: {
  (selection: DocgenShardTurboSelection): (args: ReadonlyArray<string>) => ReadonlyArray<string>;
  (args: ReadonlyArray<string>, selection: DocgenShardTurboSelection): ReadonlyArray<string>;
} = dual(2, (args: ReadonlyArray<string>, selection: DocgenShardTurboSelection): ReadonlyArray<string> => {
  if (!runsUnassignedDocgenPackages(selection.shard)) {
    return [...A.filter(args, P.not(isTurboFilterArg)), ...A.map(selection.selected, (name) => `--filter=${name}`)];
  }
  const owned = HashSet.fromIterable(docgenShardPackages(selection.assigned, selection.shard));
  return pipe(
    selection.assigned,
    A.filter((name) => !HashSet.has(owned, name)),
    A.map((name) => `--filter=!${name}`),
    (exclusions) => [...args, ...exclusions]
  );
});

/**
 * Describe a shard's part of the proof for the run log.
 *
 * **Example** (Describe a shard)
 *
 * ```ts import.meta.vitest name="Describe a shard"
 * import { describeDocgenShard, DocgenShard } from "@beep/repo-cli/test/Docgen"
 * import * as O from "effect/Option"
 *
 * describeDocgenShard(O.some(DocgenShard.make({ count: 3, index: 2 }))) // => "2/3"
 * describeDocgenShard(O.none()) // => "whole proof"
 * ```
 *
 * @param shard - Shard this process runs, if any.
 * @returns The selector text, or `whole proof`.
 * @category formatting
 * @since 0.0.0
 */
export const describeDocgenShard = (shard: O.Option<DocgenShard>): string =>
  O.match(shard, { onNone: () => "whole proof", onSome: renderDocgenShard });
