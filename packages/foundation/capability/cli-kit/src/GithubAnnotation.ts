/**
 * GitHub Actions annotations: the severities and the optional file, position and title properties.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $CliKitId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as S from "effect/Schema";

const $I = $CliKitId.create("GithubAnnotation");

/**
 * **Example** (Read the annotation severity vocabulary)
 *
 * ```ts
 * import { AnnotationLevel } from "@beep/cli-kit/GithubAnnotation"
 *
 * console.log(AnnotationLevel.literals) // ["error", "warning", "notice"]
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const AnnotationLevel = LiteralKit(["error", "warning", "notice"]).pipe(
  $I.annoteSchema("AnnotationLevel", { description: "The severity of a GitHub annotation." })
);
/**
 * A severity accepted by GitHub Actions annotations.
 *
 * @category type-level
 * @since 0.0.0
 */
export type AnnotationLevel = typeof AnnotationLevel.Type;

/**
 * What an annotation says about where it points and what it is called.
 *
 * **Example** (Validate annotation properties)
 *
 * ```ts
 * import { GithubAnnotationProperties } from "@beep/cli-kit/GithubAnnotation"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(GithubAnnotationProperties)({ level: "notice", title: "Build" })) // true
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class GithubAnnotationProperties extends S.Opaque<
  GithubAnnotationProperties,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    /** `error`, `warning` or `notice`. */
    level: AnnotationLevel.pipe(
      $I.annoteKey("GithubAnnotationProperties.level", { description: "The level field of a GitHub annotation." })
    ),
    /** The repository-relative path of the annotated file. */
    file: S.optionalKey(S.String).pipe(
      $I.annoteKey("GithubAnnotationProperties.file", { description: "The file field of a GitHub annotation." })
    ),
    /** The first annotated line, 1-based. */
    line: S.optionalKey(S.Finite).pipe(
      $I.annoteKey("GithubAnnotationProperties.line", { description: "The line field of a GitHub annotation." })
    ),
    /** The first annotated column, 1-based. */
    col: S.optionalKey(S.Finite).pipe(
      $I.annoteKey("GithubAnnotationProperties.col", { description: "The col field of a GitHub annotation." })
    ),
    /** The last annotated line. */
    endLine: S.optionalKey(S.Finite).pipe(
      $I.annoteKey("GithubAnnotationProperties.endLine", { description: "The endLine field of a GitHub annotation." })
    ),
    /** The last annotated column. */
    endColumn: S.optionalKey(S.Finite).pipe(
      $I.annoteKey("GithubAnnotationProperties.endColumn", {
        description: "The endColumn field of a GitHub annotation.",
      })
    ),
    /** A short title shown above the annotation. */
    title: S.optionalKey(S.String).pipe(
      $I.annoteKey("GithubAnnotationProperties.title", { description: "The title field of a GitHub annotation." })
    ),
  }).pipe(
    $I.annoteSchema("GithubAnnotationProperties", {
      description: "A GitHub annotation level and optional source position and title.",
    })
  )
) {}
/**
 * **Example** (Refer to the plain input)
 *
 * ```ts
 * import { GithubAnnotationProperties } from "@beep/cli-kit/GithubAnnotation"
 * import * as S from "effect/Schema"
 *
 * const plain: GithubAnnotationProperties.Encoded = { level: "error", title: "Lint", file: "src/a.ts", line: 3 }
 * console.log(S.is(GithubAnnotationProperties)(plain)) // true
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export declare namespace GithubAnnotationProperties {
  /** The plain, unbranded shape callers pass, so an object literal works.
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof GithubAnnotationProperties.Encoded;
}
