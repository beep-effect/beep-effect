/**
 * Status vocabularies: each status has a Unicode glyph, an ASCII fallback, a token and a rank, and the core
 * vocabulary covers success, failure, warning, info, skip and pending.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Arr from "effect/Array"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"

import { sanitize } from "./Fmt.ts"
import type { GlyphSet } from "./Glyphs.ts"
import { Style, TokenName } from "./Token.ts"
import { $CliKitId } from "./internal/CliKitId.ts"

const $I = $CliKitId.create("Status")

class UnknownStatusError extends S.TaggedError<UnknownStatusError, { readonly brand: unique symbol }>(
  $I`UnknownStatusError`
)(
  "UnknownStatusError",
  {
    message: S.String.pipe(
      $I.annoteKey("UnknownStatusError.message", {
        description: "The unknown status name and the available names in the vocabulary."
      })
    )
  },
  $I.annoteError<UnknownStatusError>("UnknownStatusError", {
    description: "A status name was not present in the CLI status vocabulary."
  })
) {}

/**
 * How one status looks: a Unicode glyph, an ASCII fallback, a token and a rank.
 *
 * **Example** (Validate a status definition)
 *
 * ```ts import.meta.vitest name="Validate a status definition"
 * import { StatusDef, Status } from "@beep/cli-kit/Status"
 * import * as S from "effect/Schema"
 *
 * S.is(StatusDef)(Status.core.def("success")) // => true
 * ```
 *
 * @category schemas
 */
export class StatusDef extends S.Opaque<StatusDef, { readonly brand: unique symbol }>()(
  S.Struct({
    /**
     * The Unicode glyph.
     */
    glyph: S.String.pipe($I.annoteKey("StatusDef.glyph", { description: "The glyph field of StatusDef." })),
    /**
     * The ASCII fallback, used when the theme's glyphs are ASCII.
     */
    ascii: S.String.pipe($I.annoteKey("StatusDef.ascii", { description: "The ascii field of StatusDef." })),
    /**
     * The semantic token, or an explicit style, the glyph is painted with.
     */
    token: S.Union([TokenName, Style]).pipe(
      $I.annoteKey("StatusDef.token", { description: "The token field of StatusDef." })
    ),
    /**
     * Severity for {@link Status.worst}: the highest rank wins.
     */
    rank: S.Finite.pipe($I.annoteKey("StatusDef.rank", { description: "The rank field of StatusDef." }))
  }).pipe($I.annoteSchema("StatusDef", { description: "The resolved appearance and rank of a status." }))
) {}
/**
 * **Example** (Refer to the plain input)
 *
 * ```ts import.meta.vitest name="Refer to the plain input"
 * import { StatusDef } from "@beep/cli-kit/Status"
 * import * as S from "effect/Schema"
 *
 * const plain: StatusDef.Encoded = { glyph: "⧖", ascii: "[time]", token: "warning", rank: 85 }
 * S.is(StatusDef)(plain) // => true
 * ```
 *
 * @category type-level
 */
export declare namespace StatusDef {
  /** The plain, unbranded shape callers pass, so an object literal works.
   * @category type-level
   */
  export type Encoded = typeof StatusDef.Encoded
}

/**
 * **Example** (Validate a built-in status)
 *
 * ```ts import.meta.vitest name="Validate a built-in status"
 * import { CoreStatusName } from "@beep/cli-kit/Status"
 * import * as S from "effect/Schema"
 *
 * S.is(CoreStatusName)("success") // => true
 * ```
 *
 * @category schemas
 */
export const CoreStatusName = LiteralKit(["success", "failure", "warning", "info", "skip", "pending"]).pipe(
  $I.annoteSchema("CoreStatusName", { description: "The six built-in names in the CLI status vocabulary." })
)
/**
 * @category type-level
 */
export type CoreStatusName = typeof CoreStatusName.Type

/**
 * An open vocabulary of statuses.
 *
 * **Details**
 *
 * Start from `Status.core` and add your own with `extend`. The names are a type parameter,
 * so `def` and `worst` reject a name the vocabulary does not have at compile time.
 *
 * **Example** (Extend statuses and select the most severe)
 *
 * ```ts import.meta.vitest name="Extend statuses and select the most severe"
 * import { Status } from "@beep/cli-kit/Status"
 *
 * const vocab = Status.extend({
 * 	timeout: { glyph: "⏱", ascii: "[time]", token: "warning", rank: 85 },
 * })
 * const worst = vocab.worst(["success", "timeout"])
 * worst // => "timeout"
 * ```
 *
 * @category models
 */
export class Status<Names extends string> {
  private readonly defs: Readonly<Record<Names | CoreStatusName, StatusDef.Encoded>>

  private constructor(defs: Readonly<Record<Names | CoreStatusName, StatusDef.Encoded>>) {
    this.defs = defs
  }

  /**
   * The core vocabulary: success, skip, pending, info, warning and failure, by rank 10, 20, 30, 40, 60, 90.
   *
   * **Example** (Inspect the built-in failure rank)
   *
   * ```ts import.meta.vitest name="Inspect the built-in failure rank"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * Status.core.def("failure").rank // => 90
   * ```
   *
   * @category constants
   */
  static readonly core: Status<CoreStatusName> = new Status<CoreStatusName>({
    success: { glyph: "✓", ascii: "[ok]", token: "success", rank: 10 },
    skip: { glyph: "↷", ascii: "[skip]", token: "muted", rank: 20 },
    pending: { glyph: "◯", ascii: "[ ]", token: "muted", rank: 30 },
    info: { glyph: "ℹ", ascii: "[info]", token: "info", rank: 40 },
    warning: { glyph: "⚠", ascii: "[warn]", token: "warning", rank: 60 },
    failure: { glyph: "✗", ascii: "[FAIL]", token: "failure", rank: 90 }
  })

  /**
   * The core vocabulary plus `extra`; an entry that reuses a core name replaces it.
   *
   * - `extra` — the statuses to add, by name
   *
   * **Example** (Extend the core vocabulary)
   *
   * ```ts import.meta.vitest name="Extend the core vocabulary"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * const vocab = Status.extend({ timeout: { glyph: "⏱", ascii: "[time]", token: "warning", rank: 85 } })
   * vocab.worst(["success", "timeout"]) // => "timeout"
   * ```
   *
   * @category constructors
   */
  static readonly extend = <const Extra extends Record<string, StatusDef.Encoded>>(
    extra: Extra
  ): Status<CoreStatusName | (keyof Extra & string)> => Status.core.extend(extra)

  /**
   * This vocabulary plus `extra`; an entry that reuses a name replaces it.
   *
   * - `extra` — the statuses to add, by name
   *
   * **Example** (Override a vocabulary entry)
   *
   * ```ts import.meta.vitest name="Override a vocabulary entry"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * const vocab = Status.core.extend({ warning: { glyph: "?", ascii: "[warn]", token: "warning", rank: 5 } })
   * vocab.def("warning").rank // => 5
   * ```
   *
   * @category combinators
   */
  extend<const Extra extends Record<string, StatusDef.Encoded>>(extra: Extra): Status<Names | (keyof Extra & string)> {
    return new Status<Names | (keyof Extra & string)>({ ...this.defs, ...extra })
  }

  /**
   * The definition of a status.
   *
   * **Gotchas**
   *
   * A name the vocabulary does not have is a defect: it throws an `Error` naming it and the names that exist. The
   * types already reject one, so it is reachable only through a cast.
   *
   * - `name` — a name in this vocabulary
   *
   * **Example** (Read a status definition)
   *
   * ```ts import.meta.vitest name="Read a status definition"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * Status.core.def("success").ascii // => "[ok]"
   * ```
   *
   * @category getters
   */
  def(name: Names | CoreStatusName): StatusDef.Encoded {
    if (!R.has(this.defs, name)) {
      throw UnknownStatusError.make({
        message: `Unknown status "${name}"; this vocabulary has: ${Arr.join(R.keys(this.defs), ", ")}`
      })
    }
    return this.defs[name]
  }

  /**
   * The full definition of a status as an immutable snapshot, for a caller that stores it.
   *
   * **Details**
   *
   * `def` answers the vocabulary's own entry. `resolve` answers a readonly copy, so a document node that holds
   * the definition stays plain data and editing it cannot change the vocabulary. The copy is shallow: a
   * `token` given as a `Style` keeps its own identity. Throws on an unknown name, as {@link Status.def} does;
   * storing an empty definition in a document instead would fail far from the cause.
   *
   * - `name` — a name in this vocabulary
   *
   * **Example** (Store a copied definition)
   *
   * ```ts import.meta.vitest name="Store a copied definition"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * const snapshot = Status.core.resolve("success")
   * snapshot === Status.core.def("success") // => false
   * ```
   *
   * @category getters
   */
  resolve(name: Names): StatusDef.Encoded {
    return { ...this.def(name) }
  }

  /**
   * A status's glyph from a glyph set: `def.ascii` for an ASCII set, `def.glyph` otherwise. Unpainted, for a caller
   * that draws it itself (an Ink tree, a reporter).
   *
   * **Details**
   *
   * Throws on an unknown name, as {@link Status.def} does. The glyph is sanitised, as text in a document is: escape
   * sequences and control characters in a vocabulary's glyph are removed, so a glyph built from data cannot paint the
   * terminal, plant a hyperlink or move the cursor. Every kit path that draws a status glyph takes it from here.
   *
   * - `name` — a name in this vocabulary
   * - `glyphs` — the glyph set, such as `Glyphs.unicode`, `Glyphs.ascii` or a theme's
   *
   * **Example** (Choose an ASCII status glyph)
   *
   * ```ts import.meta.vitest name="Choose an ASCII status glyph"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * import { Glyphs } from "@beep/cli-kit/Glyphs"
   *
   * Status.core.glyph("success", Glyphs.ascii) // => "[ok]"
   * ```
   *
   * @category formatting
   */
  glyph(name: Names, glyphs: GlyphSet.Encoded): string {
    const def = this.def(name)
    return sanitize(glyphs.kind === "ascii" ? def.ascii : def.glyph)
  }

  /**
   * The status with the highest rank; a tie goes to the one that comes first in `names`.
   *
   * **Gotchas**
   *
   * `rank` is SEVERITY, not an aggregation policy: the higher rank wins, so in `Status.core` a `skip` outranks a
   * `success`. A consumer whose aggregate differs (a test run where passes dominate skips, say) folds its own
   * rule over the names instead of reading this.
   *
   * Takes at least one name, so the answer is always a name. For an array that may be empty, use
   * {@link Status.worstOption}. They are two methods because a literal and an array variable are the same
   * array at runtime, so one method could not return a name for one and an `Option` for the other.
   *
   * - `names` — the statuses to compare
   *
   * **Example** (Compare severity and preserve tie order)
   *
   * ```ts import.meta.vitest name="Compare severity and preserve tie order"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * Status.core.worst(["success", "skip"]) // => "skip"
   * Status.core.worst(["warning", "warning"]) // => "warning"
   * ```
   *
   * @category folding
   */
  worst(names: Arr.NonEmptyReadonlyArray<Names>): Names {
    let worst = names[0]
    for (const name of names) {
      if (this.def(name).rank > this.def(worst).rank) worst = name
    }
    return worst
  }

  /**
   * The status with the highest rank of an array that may be empty: `None` when it is, otherwise `Some` of
   * the worst, a tie going to the one that comes first in `names`. Rank is severity, not an aggregation policy; see
   * {@link Status.worst}.
   *
   * - `names` — the statuses to compare
   *
   * **Example** (Handle an empty status list)
   *
   * ```ts import.meta.vitest name="Handle an empty status list"
   * import { Status } from "@beep/cli-kit/Status"
   *
   * import * as O from "effect/Option"
   *
   * O.isNone(Status.core.worstOption([])) // => true
   * O.getOrElse(Status.core.worstOption(["success", "failure"]), () => "empty") // => "failure"
   * ```
   *
   * @category folding
   */
  worstOption(names: ReadonlyArray<Names>): O.Option<Names> {
    return Arr.isReadonlyArrayNonEmpty(names) ? O.some(this.worst(names)) : O.none()
  }
}
