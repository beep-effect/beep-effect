/**
 * Expose an inspectable filesystem through the test volume service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { pipe } from "effect/Function"
import * as Order from "effect/Order"

import type { MemoryFileSystemVolume } from "../MemoryFileSystem.ts"
import { MemoryFileSystemVolumeStat } from "./ports.ts"
import { normalizeAbsolute } from "./seed.ts"
import type { InspectableFileSystem } from "./volume.ts"

const decoder = new TextDecoder()

/**
 * Adapts an inspectable engine into synchronous queries of its committed volume.
 *
 * **Details**
 *
 * Point queries normalize absolute paths and use the engine's O(depth) literal
 * lookup, including its case-folding policy; only `snapshot` and `paths` walk
 * the whole tree, because that is what they answer. Snapshots and byte reads copy file data;
 * `paths` lists file paths in string order. Directory reads retain stored names.
 *
 * **Gotchas**
 *
 * Symbolic links are inspected literally rather than followed, including links
 * in intermediate path components. Missing entries return `undefined` from
 * value queries and `false` from presence predicates.
 *
 * **Example** (Read a file through the synchronous view)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { makeVolumeService } from "./view.ts"
 * import { EngineOptions, makeInspectableWith } from "./volume.ts"
 *
 * const engine = Effect.runSync(makeInspectableWith(EngineOptions.make({ caseSensitive: true })))
 * Effect.runSync(engine.fileSystem.writeFileString("/greeting.txt", "hello"))
 * const view = makeVolumeService(engine)
 * console.log(view.text("/greeting.txt")) // hello
 * ```
 *
 * @category constructors
 */
export const makeVolumeService = (engine: InspectableFileSystem): MemoryFileSystemVolume => {
  const at = (path: string) => engine.lookup(normalizeAbsolute(path))
  return {
    snapshot: () => {
      const record: Record<string, Uint8Array> = {}
      for (const entry of engine.entries()) {
        if (entry.data !== undefined) {
          record[entry.path] = entry.data.slice()
        }
      }
      return record
    },
    text: (path) => {
      const data = at(path)?.data
      return data === undefined ? undefined : decoder.decode(data)
    },
    bytes: (path) => at(path)?.data?.slice(),
    has: (path) => at(path) !== undefined,
    paths: () =>
      pipe(
        engine.entries(),
        A.filter((entry) => entry.data !== undefined),
        A.map((entry) => entry.path),
        A.sort(Order.String)
      ),
    readDirectory: (path) => engine.list(normalizeAbsolute(path)),
    isDirectory: (path) => at(path)?.type === "Directory",
    mtime: (path) => at(path)?.mtime,
    readLink: (path) => {
      const entry = at(path)
      return entry?.type === "SymbolicLink" ? entry.target : undefined
    },
    lstat: (path) => {
      const entry = at(path)
      if (entry === undefined) return undefined
      const kind = entry.type === "File" ? "file" : entry.type === "Directory" ? "directory" : "symlink"
      return MemoryFileSystemVolumeStat.make({ kind, mtimeMs: entry.mtime, size: entry.size })
    }
  }
}
