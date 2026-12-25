/**
 * SHA-256 digests of the identity texts and command lines proof reuse compares.
 *
 * **Details**
 *
 * Every digest uses Effect's platform `Digest` service over the UTF-8 bytes of
 * one text.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";

const digestBytes = Effect.fn("Yeet.ProofDigest.digestBytes")(function* (
  bytes: Uint8Array
): Effect.fn.Return<string, never, Digest.Digest> {
  const crypto = yield* Digest.Digest;
  const digest = yield* crypto.digest(Digest.sha256, bytes);
  return Hex.encode(digest);
});

/**
 * Hash one text with SHA-256, as lowercase hexadecimal.
 *
 * **Example** (Digest a stable identity text)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { proofTextDigest } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(Effect.isEffect(proofTextDigest("platform=linux"))) // true
 * ```
 *
 * @param text - Text to digest.
 * @returns Lowercase hexadecimal SHA-256 digest.
 * @category utilities
 * @since 0.0.0
 */
export const proofTextDigest = (text: string): Effect.Effect<string, never, Digest.Digest> =>
  digestBytes(new TextEncoder().encode(text));

/**
 * Digest one lane's command text.
 *
 * **Details**
 *
 * The command text is the rendered `command args...` string the inner-lane
 * report carries; hashing it (rather than storing it) keeps the digest fixed-width
 * and lets two lanes with the same command line share a digest.
 *
 * **Example** (Derive a command digest effect)
 *
 * ```ts
 * import { proofCommandDigest } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(proofCommandDigest("bun run check"))) // true
 * ```
 *
 * @param commandText - Rendered lane command line.
 * @returns Lowercase hexadecimal SHA-256 digest.
 * @category utilities
 * @since 0.0.0
 */
export const proofCommandDigest = Effect.fn("Yeet.proofCommandDigest")(function* (
  commandText: string
): Effect.fn.Return<string, never, Digest.Digest> {
  return yield* digestBytes(new TextEncoder().encode(commandText));
});
