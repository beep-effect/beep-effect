import { $SemanticaId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type { CanaryOptions } from "@/canary/Command";
import type {
  AnchorRejected,
  C0ExecutionFailed,
  DocumentUnavailable,
  GoldUnavailable,
  LedgerFailed,
  ModelRevisionUnpinned,
  ProjectionFailed,
  ReportInvalid,
} from "@/schema/Errors";
import type { C1ExecutionResult } from "@/schema/Execution";
import type { C1EvalReport } from "@/schema/Projection";

const $I = $SemanticaId.create("services/CanaryC1");

type CanaryC1Failure =
  | AnchorRejected
  | C0ExecutionFailed
  | DocumentUnavailable
  | GoldUnavailable
  | LedgerFailed
  | ModelRevisionUnpinned
  | ProjectionFailed
  | ReportInvalid;

interface CanaryC1Shape {
  readonly run: (options: CanaryOptions, measure?: boolean) => Effect.Effect<C1EvalReport, CanaryC1Failure>;
  readonly runWithSnapshot: (options: CanaryOptions) => Effect.Effect<C1ExecutionResult, CanaryC1Failure>;
}

/**
 * Headless C1 workflow service over C0 truth and disposable projections.
 *
 * **Example** (Access the C1 runner)
 *
 * ```ts
 * import { CanaryC1 } from "@/services/CanaryC1"
 * import * as Effect from "effect/Effect";
 * const program = CanaryC1.pipe(Effect.map((service) => typeof service.run))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CanaryC1 extends Context.Service<CanaryC1, CanaryC1Shape>()($I`CanaryC1`) {}
