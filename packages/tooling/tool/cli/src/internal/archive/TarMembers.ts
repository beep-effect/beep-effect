/**
 * The members of an in-memory tar archive, read through `effect/encoding/Tar`.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import * as Tar from "effect/encoding/Tar";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

/**
 * One tar member as Python's `tarfile.getmembers()` lists it: PAX and GNU
 * long-name records folded into it, a directory named without its trailing
 * slash, and the body bytes of a regular file.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export interface TarMember {
  readonly data: ReadonlyArray<Uint8Array>;
  readonly file: boolean;
  readonly name: string;
  readonly size: number;
}

/**
 * Read every member of a tar archive with its body.
 *
 * **Example** (Read an empty archive)
 *
 * ```ts
 * import { readTarMembers } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readTarMembers(new Uint8Array(1024)))) // true
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const readTarMembers = (archive: Uint8Array): Effect.Effect<ReadonlyArray<TarMember>, Tar.TarError> =>
  Stream.make(archive).pipe(
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.mapEffect((entry) =>
      Effect.map(
        Stream.runCollect(entry.body),
        (data): TarMember => ({
          name: entry.header.type === "Directory" ? Str.replace(/\/+$/u, "")(entry.header.path) : entry.header.path,
          file: entry.header.type === "File",
          size: entry.header.size,
          data,
        })
      )
    ),
    Stream.runCollect
  );
