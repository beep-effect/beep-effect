/**
 * Schemas for a generated Markdown index directory: one generated file and one
 * difference between the committed directory and what the generator produces.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/IdiomIndex/IdiomIndex.model");

/**
 * **Example** (Describe a generated file)
 *
 * ```ts import.meta.vitest name="Describe a generated file"
 * import { IdiomIndexFile } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * const file = IdiomIndexFile.make({ file: "time.md", entries: 2, content: "# time\n" })
 * file.entries // => 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomIndexFile extends S.Opaque<IdiomIndexFile, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    entries: S.Natural,
    content: S.String,
  }).pipe(
    $I.annoteSchema("IdiomIndexFile", {
      description:
        "One generated file of an idiom index directory: its name, how many index rows it holds and its full text.",
    })
  )
) {}

/**
 * **Example** (Name a drift kind)
 *
 * ```ts import.meta.vitest name="Name a drift kind"
 * import { IdiomIndexDriftChange } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * IdiomIndexDriftChange.Enum.extra // => "extra"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const IdiomIndexDriftChange = LiteralKit(["missing", "changed", "extra"]).pipe(
  $I.annoteSchema("IdiomIndexDriftChange", {
    description:
      "How a committed idiom index file differs from the generated one: missing, changed, or extra (committed but no longer generated).",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type IdiomIndexDriftChange = typeof IdiomIndexDriftChange.Type;

/**
 * **Example** (Report a missing file)
 *
 * ```ts import.meta.vitest name="Report a missing file"
 * import { IdiomIndexDrift } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * const drift = IdiomIndexDrift.make({ file: "README.md", change: "missing" })
 * drift.change // => "missing"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomIndexDrift extends S.Opaque<IdiomIndexDrift, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    change: IdiomIndexDriftChange,
  }).pipe(
    $I.annoteSchema("IdiomIndexDrift", {
      description: "One difference between a committed idiom index directory and what its generator produces.",
    })
  )
) {}
