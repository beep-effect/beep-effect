/**
 * The kit-wide dependency-section vocabulary: one concept spelled two ways.
 *
 * **Details**
 *
 * A manifest declares dependencies under four *field names*
 * (`dependencies` … `optionalDependencies`); a consumer usually branches on the
 * four short *kinds* (`prod` … `optional`). Both spellings live here once,
 * instead of a private copy in each manifest and lockfile model.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $NpmSpecId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";

const $I = $NpmSpecId.create("DependencySection");

/**
 * **Example** (Decode a short dependency kind)
 *
 * ```ts
 * import { DependencyKind } from "@beep/npm-spec/DependencySection";
 * import * as S from "effect/Schema";
 *
 * console.log(S.decodeUnknownSync(DependencyKind)("dev")) // dev
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const DependencyKind = LiteralKit(["prod", "dev", "peer", "optional"]).pipe(
  $I.annoteSchema("DependencyKind", {
    description:
      "The short dependency kind: which dependency map an entry came from, named the way consumers branch on it.",
  })
);

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type DependencyKind = typeof DependencyKind.Type;

/**
 * **Example** (Decode a manifest dependency field)
 *
 * ```ts
 * import { DependencyField } from "@beep/npm-spec/DependencySection";
 * import * as S from "effect/Schema";
 *
 * console.log(S.decodeUnknownSync(DependencyField)("peerDependencies")) // peerDependencies
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const DependencyField = LiteralKit([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]).pipe(
  $I.annoteSchema("DependencyField", {
    description:
      "The manifest field name a dependency is declared under, matching the `package.json` / `package-lock.json` key exactly.",
  })
);

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type DependencyField = typeof DependencyField.Type;
