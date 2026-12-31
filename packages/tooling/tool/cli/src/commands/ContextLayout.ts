import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { DomainError } from "@beep/repo-utils"
import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/ContextLayout")
const Layer = LiteralKit(["contract", "domain", "host", "local", "web"])
const Context = S.String.check(
  S.isPattern(/^(?!(?:drivers|ecosystem|foundation|tooling|shared)$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u)
)
const Metadata = S.Struct({ family: S.Literal("context"), context: Context, layer: Layer }).pipe(
  $I.annoteSchema("ContextMetadata", { description: "Business slice and layer recorded in a workspace manifest." })
)
const claimsContext = S.is(S.Struct({ family: S.Literal("context") }))
const isMetadata = S.is(Metadata)
const isLayer = S.is(Layer)

const fromName = (name: string) => {
  const parts = Str.split(name, "-")
  const metadata = { family: "context", context: A.join(A.dropRight(parts, 1), "-"), layer: A.lastNonEmpty(parts) }
  return isMetadata(metadata)
    ? Effect.succeed(metadata)
    : Effect.fail(
        DomainError.make({
          message:
            "Use --family context with a lowercase slice and layer, for example review-domain. Supported layers are contract, domain, host, local and web."
        })
      )
}

const matches = (beep: unknown, context: string | undefined, layer: string) =>
  isMetadata(beep) && beep.context === context && beep.layer === layer
const technicalRoot = S.is(S.Literals(["drivers", "ecosystem", "foundation", "tooling"]))

const check = Effect.fn("ContextLayout.check")((
  path: string,
  name: string,
  beep: unknown
): Effect.Effect<void, DomainError> => {
  const parts = Str.split(path, "/")
  const [root, context, layer] = parts
  if (root !== "packages" || parts.length !== 3 || technicalRoot(context) || !isLayer(layer)) {
    return claimsContext(beep)
      ? Effect.fail(
          DomainError.make({ message: `${path}/package.json declares a context outside packages/<slice>/<layer>.` })
        )
      : Effect.void
  }
  const expected = `@beep/${context}-${layer}`
  if (name !== expected)
    return Effect.fail(DomainError.make({ message: `${path}/package.json must be named ${expected}, found ${name}.` }))
  return matches(beep, context, layer)
    ? Effect.void
    : Effect.fail(
        DomainError.make({
          message: `${path}/package.json requires beep.family=context, beep.context=${context} and beep.layer=${layer}. Use create-package ${context}-${layer} --family context.`
        })
      )
})

const checkExisting = Effect.fn("ContextLayout.checkExisting")((
  path: string,
  name: string,
  beep: unknown
): Effect.Effect<void, DomainError> => {
  if (beep === undefined && path === "packages/shared/domain" && name === "@beep/shared-domain") return Effect.void
  if (beep === undefined && path === "packages/law-practice/domain" && name === "@beep/law-practice-domain")
    return Effect.void
  return check(path, name, beep)
})

/**
 * Derives slice ownership from a package name and checks the manifest against its directory.
 *
 * **Example** (Validate a Review domain)
 *
 * ```ts
 * import { ContextLayout } from "@beep/repo-cli/commands/ContextLayout"
 * import * as Effect from "effect/Effect"
 *
 * const metadata = Effect.runSync(ContextLayout.fromName("review-domain"))
 * Effect.runSync(ContextLayout.check("packages/review/domain", "@beep/review-domain", metadata))
 * ```
 *
 * @category utilities
 */
export const ContextLayout = { Metadata, check, checkExisting, fromName }
