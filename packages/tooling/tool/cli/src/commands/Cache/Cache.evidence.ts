/**
 * Bounded immutable file verification shared by Cache evidence consumers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { readContainedFileBytesNoFollow } from "@beep/repo-cli-kit/cli/FsGuards";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CacheCommandError } from "./Cache.errors.ts";

/**
 * Read a required contained experiment artifact within its byte bound.
 *
 * **Example** (Plan a bounded file read)
 *
 * ```ts
 * import { readCacheExperimentBytes } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(readCacheExperimentBytes("/repo", "fixture.txt", 4096)))
 * ```
 *
 * @internal
 * @category queries
 * @since 0.0.0
 */
export const readCacheExperimentBytes = Effect.fn("CacheEvidence.readExperimentBytes")(function* (
  root: string,
  relative: string,
  limit = 1024 * 1024
) {
  const read = yield* readContainedFileBytesNoFollow(root, relative, S.Natural.make(limit));
  return yield* read.contents.pipe(
    Effect.fromOption(() => CacheCommandError.new(`Required bounded experiment artifact is missing: ${relative}`))
  );
});

/**
 * Decode experiment bytes without silently replacing malformed UTF-8.
 *
 * **Example** (Decode exact UTF-8 bytes)
 *
 * ```ts
 * import { decodeCacheExperimentText } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(decodeCacheExperimentText(new TextEncoder().encode("fixture"))))
 * ```
 *
 * @internal
 * @param bytes - Original artifact bytes to decode with strict UTF-8 validation.
 * @returns Decoded text or a typed failure for malformed UTF-8.
 * @category queries
 * @since 0.0.0
 */
export const decodeCacheExperimentText = (bytes: Uint8Array) =>
  Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: () => CacheCommandError.new("Experiment artifact contains invalid UTF-8."),
  });
