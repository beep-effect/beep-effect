/**
 * Schemas of the static import graph: its failure, the workspaces it enters
 * and the closure it returns.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Lint/PolicyFingerprint.schemas");

/**
 * Reading the source tree or walking its import graph failed.
 *
 * **Example** (Construct a graph error)
 *
 * ```ts
 * import { PolicyFingerprintError } from "@beep/repo-cli/commands/Ci/PolicyFingerprintGraph.schemas"
 *
 * const error = PolicyFingerprintError.make({ message: "Cannot read turbo.json", cause: "turbo.json" })
 * console.log(error._tag) // "PolicyFingerprintError"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PolicyFingerprintError extends S.TaggedError<PolicyFingerprintError, { readonly brand: unique symbol }>()(
  $I`PolicyFingerprintError`,
  {
    message: S.String,
    cause: S.Defect({ includeStack: true }),
  },
  $I.annoteError<PolicyFingerprintError>("PolicyFingerprintError", {
    description: "Reading the source tree or walking its import graph failed.",
  })
) {}

/**
 * One workspace package the import graph can enter: its directory and raw
 * `exports` / `imports` maps.
 *
 * **Example** (Describe a workspace)
 *
 * ```ts
 * import { PolicyWorkspace } from "@beep/repo-cli/commands/Ci/PolicyFingerprintGraph.schemas"
 * import * as S from "effect/Schema"
 *
 * const workspace = { name: "@beep/x", directory: "packages/x", exports: { ".": "./src/index.ts" }, imports: undefined }
 * console.log(S.is(PolicyWorkspace)(workspace)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PolicyWorkspace extends S.Opaque<PolicyWorkspace, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    directory: S.String,
    exports: S.Unknown,
    imports: S.Unknown,
  }).pipe(
    $I.annoteSchema("PolicyWorkspace", {
      description: "A workspace package's directory and its raw exports and imports maps.",
    })
  )
) {}

/**
 * **Example** (Describe an empty closure)
 *
 * ```ts
 * import { PolicyClosure } from "@beep/repo-cli/commands/Ci/PolicyFingerprintGraph.schemas"
 * import * as HashSet from "effect/HashSet"
 *
 * const closure = PolicyClosure.make({ modules: HashSet.empty(), opaqueWorkspaces: HashSet.empty() })
 * console.log(HashSet.size(closure.modules)) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PolicyClosure extends S.Opaque<PolicyClosure, { readonly brand: unique symbol }>()(
  S.Struct({
    modules: S.HashSet(S.String).pipe(
      $I.annoteKey("PolicyClosure.modules", { description: "Every module reached, repo-relative." })
    ),
    opaqueWorkspaces: S.HashSet(S.String).pipe(
      $I.annoteKey("PolicyClosure.opaqueWorkspaces", {
        description: "Workspace directories holding a reached non-literal dynamic import.",
      })
    ),
  }).pipe($I.annoteSchema("PolicyClosure", { description: "The modules an entry reaches." }))
) {}
