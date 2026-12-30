/**
 * Private identity for @beep/corpus-restore.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives corpus-restore identifiers without loading the package registry.
 *
 * **Example** (Identify CorpusCommandError)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $CorpusRestoreId } from "./CorpusRestoreId.ts"
 *
 * const id = $CorpusRestoreId.create("CorpusRestore.errors")
 * strictEqual(id.make("CorpusCommandError"), "@beep/corpus-restore/CorpusRestore.errors/CorpusCommandError")
 * ```
 *
 * @category configuration
 */
export const $CorpusRestoreId = /*#__PURE__*/ $BeepId.create("corpus-restore")
