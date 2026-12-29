/**
 * Artifact constructors for runtime-neutral file processing operations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import type * as Digest from "effect/crypto/Digest"

import { Sha256HexFromBytes } from "@beep/schema"
import { A } from "@beep/utils"

import { ArtifactId } from "./Artifact.schema.ts"

const deriveArtifactIdDigest = S.decodeUnknownEffect(Sha256HexFromBytes)
const decodeDerivedArtifactId = S.decodeUnknownEffect(ArtifactId)
const artifactIdTextEncoder = new TextEncoder()

/**
 * Derive a stable artifact identifier from deterministic artifact parts.
 *
 * **Details**
 *
 * The `Digest.Digest` service hashes the joined parts. Decoding the derived identifier can fail with `SchemaError`.
 *
 * **Example** (Derive id from artifact parts)
 *
 * ```ts
 * import * as BunCrypto from "@effect/platform-bun/BunCrypto"
 * import { deriveArtifactId } from "@beep/file-processing/Artifact"
 * import * as Effect from "effect/Effect";
 * const program = Effect.gen(function* () {
 *   const id = yield* deriveArtifactId(["artifact:parent", "children/message.txt"])
 *   return id.startsWith("artifact:")
 * })
 *
 * Effect.runPromise(program.pipe(Effect.provide(BunCrypto.layer))).then((valid) => console.log(valid)) // true
 * ```
 *
 * @category constructors
 */
export const deriveArtifactId = Effect.fn("Artifact.deriveArtifactId")(function* (
  parts: ReadonlyArray<string>
): Effect.fn.Return<ArtifactId, S.SchemaError, Digest.Digest> {
  const digest = yield* deriveArtifactIdDigest(artifactIdTextEncoder.encode(A.join("\x1f")(parts)))
  return yield* decodeDerivedArtifactId(`artifact:${digest}`)
})
