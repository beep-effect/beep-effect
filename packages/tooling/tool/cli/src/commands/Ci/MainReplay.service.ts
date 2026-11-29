/**
 * Service contract of the merge-timestamp replay: where its certainty corpus
 * comes from.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { decodeCiCertaintyCorpus } from "./Certainty.ts";
import { CiCommandError } from "./Ci.errors.ts";
import type { CiCertaintyCorpus } from "./Certainty.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/MainReplay.service");

/**
 * **Details**
 *
 * `load` returns the corpus a `beep ci certainty --write-corpus` capture
 * saved. The replay never reads GitHub: a window is captured once, cached
 * outside the repository, and replayed as often as the calibration needs.
 *
 * **Example** (Name the operation)
 *
 * ```ts
 * import type { CiMainReplayCorpusSourceShape } from "@beep/repo-cli/commands/Ci"
 *
 * const operation: keyof CiMainReplayCorpusSourceShape = "load"
 * console.log(operation)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface CiMainReplayCorpusSourceShape {
  readonly load: (corpusPath: string) => Effect.Effect<CiCertaintyCorpus, CiCommandError>;
}

/**
 * **Example** (Access the corpus source)
 *
 * ```ts
 * import { CiMainReplayCorpusSource } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(Effect.service(CiMainReplayCorpusSource)))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CiMainReplayCorpusSource extends Context.Service<
  CiMainReplayCorpusSource,
  CiMainReplayCorpusSourceShape
>()($I`CiMainReplayCorpusSource`) {}

/**
 * Corpus source that reads and decodes a corpus file.
 *
 * **Example** (Reference the live layer)
 *
 * ```ts
 * import { CiMainReplayCorpusSourceLive } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof CiMainReplayCorpusSourceLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const CiMainReplayCorpusSourceLive: Layer.Layer<CiMainReplayCorpusSource, never, FileSystem.FileSystem> =
  Layer.effect(
    CiMainReplayCorpusSource,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      return CiMainReplayCorpusSource.of({
        load: Effect.fn("CiMainReplayCorpusSource.load")(function* (corpusPath: string) {
          const text = yield* fs
            .readFileString(corpusPath)
            .pipe(CiCommandError.mapError(`Failed to read ${corpusPath}.`));
          return yield* decodeCiCertaintyCorpus(text);
        }),
      });
    })
  );
