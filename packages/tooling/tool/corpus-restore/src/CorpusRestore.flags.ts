/**
 * Command-line flags shared by the corpus restore commands and the corpus curation commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Config from "effect/Config";
import * as Flag from "effect/cli/Flag";

/**
 * The corpus root every restore and curation command works under.
 *
 * **Example** (Name the corpus root option)
 *
 * ```ts
 * import { corpusRootFlag } from "@beep/corpus-restore"
 * import * as Command from "effect/cli/Command"
 *
 * const command = Command.make("inspect", { value: corpusRootFlag })
 * console.log(command.name) // "inspect"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const corpusRootFlag = Flag.Directory("corpus-root", { mustExist: true }).pipe(
  Flag.withFallbackConfig(Config.String("BEEP_OPPOLD_CORPUS_ROOT")),
  Flag.withDescription(
    "Salvaged corpus root containing raw/provenance.jsonl; outputs land under <corpus-root>/catalog and <corpus-root>/staging"
  )
);

/**
 * The Tika jar shared by the extraction, mail and legacy Word commands.
 *
 * **Example** (Name the Tika option)
 *
 * ```ts
 * import { tikaJarFlag } from "@beep/corpus-restore"
 * import * as Command from "effect/cli/Command"
 *
 * const command = Command.make("inspect", { value: tikaJarFlag })
 * console.log(command.name) // "inspect"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const tikaJarFlag = Flag.File("tika-jar", { mustExist: true }).pipe(
  Flag.withDescription("Apache tika-app jar used for text and metadata extraction")
);

/**
 * The PST exporter shared by the extraction and mail commands.
 *
 * **Example** (Name the PST exporter option)
 *
 * ```ts
 * import { pffexportFlag } from "@beep/corpus-restore"
 * import * as Command from "effect/cli/Command"
 *
 * const command = Command.make("inspect", { value: pffexportFlag })
 * console.log(command.name) // "inspect"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const pffexportFlag = Flag.String("pffexport").pipe(
  Flag.withDescription("pffexport binary used for PST archive export"),
  Flag.optional
);

/**
 * The Java binary that starts the Tika jar.
 *
 * **Example** (Name the Java option)
 *
 * ```ts
 * import { javaFlag } from "@beep/corpus-restore"
 * import * as Command from "effect/cli/Command"
 *
 * const command = Command.make("inspect", { value: javaFlag })
 * console.log(command.name) // "inspect"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const javaFlag = Flag.String("java").pipe(
  Flag.withDescription("java binary used to run the tika-app jar"),
  Flag.optional
);
