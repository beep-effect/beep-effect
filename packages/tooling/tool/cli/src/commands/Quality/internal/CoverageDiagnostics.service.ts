import { $RepoCliId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import type { CoverageDiagnostic } from "./CoverageDiagnostic.schemas.ts";

const $I = $RepoCliId.create("commands/Quality/internal/CoverageDiagnostics.service");

/**
 * Receives structured coverage rows when a caller opts into diagnostics.
 *
 * **Example** (Supply a diagnostic consumer)
 *
 * ```ts
 * import { CoverageDiagnostics } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 * const layer = Layer.succeed(CoverageDiagnostics, { record: () => Effect.void })
 * ```
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export class CoverageDiagnostics extends Context.Service<
  CoverageDiagnostics,
  { readonly record: (rows: ReadonlyArray<CoverageDiagnostic>) => Effect.Effect<void> }
>()($I`CoverageDiagnostics`) {}

/**
 * Deliver rows independently of the coverage verdict and console output.
 *
 * **Example** (Run without a diagnostic consumer)
 *
 * ```ts
 * import { reportCoverageDiagnostics } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 * Effect.runSync(reportCoverageDiagnostics(() => []))
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const reportCoverageDiagnostics = Effect.fn("CoverageDiagnostics.report")(function* (
  rows: () => ReadonlyArray<CoverageDiagnostic>
) {
  const diagnostics = yield* Effect.serviceOption(CoverageDiagnostics);
  if (O.isSome(diagnostics)) {
    yield* Effect.suspend(() => diagnostics.value.record(rows())).pipe(Effect.ignoreCause);
  }
});
