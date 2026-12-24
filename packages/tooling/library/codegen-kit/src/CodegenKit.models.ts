/**
 * Schema-backed modules and drift reports for generated TypeScript.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CodegenKitId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $CodegenKitId.create("CodegenKit.models");

/**
 * Formatted source content destined for one generated path.
 *
 * **Example** (Create an in-memory module)
 *
 * ```ts
 * import { GeneratedModule } from "@beep/codegen-kit"
 *
 * const module = GeneratedModule.make({ path: "schema.gen.ts", content: "export {}\n" })
 * console.log(module.path)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GeneratedModule extends S.Opaque<GeneratedModule, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.NonEmptyString,
    content: S.String,
  }).pipe(
    $I.annoteSchema("GeneratedModule", {
      description: "Formatted generated source content paired with its destination path.",
    })
  )
) {}

/**
 * **Example** (Inspect a changed status)
 *
 * ```ts
 * import { DriftStatus } from "@beep/codegen-kit"
 *
 * console.log(DriftStatus.is.changed("changed"))
 * ```
 *
 * @category diagnostics
 * @since 0.0.0
 */
export const DriftStatus = LiteralKit(["clean", "changed", "missing"]).pipe(
  $I.annoteSchema("DriftStatus", {
    description: "Comparison result for a generated destination.",
  })
);

/**
 * @see {@link DriftStatus} for the supported values.
 * @category diagnostics
 * @since 0.0.0
 */
export type DriftStatus = typeof DriftStatus.Type;

/**
 * Deterministic comparison result for one generated module.
 *
 * **Example** (Create a clean report)
 *
 * ```ts
 * import { DriftReport } from "@beep/codegen-kit"
 *
 * const report = DriftReport.make({ path: "schema.gen.ts", status: "clean", diffLines: 0 })
 * console.log(report.status)
 * ```
 *
 * @category diagnostics
 * @since 0.0.0
 */
export class DriftReport extends S.Opaque<DriftReport, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.NonEmptyString,
    status: DriftStatus,
    diffLines: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  }).pipe(
    $I.annoteSchema("DriftReport", {
      description: "Generated-module drift status and changed-line count.",
    })
  )
) {}
