/**
 * Docket intake server adapters: the Graph mailbox and calendar, the two
 * language-model agents, the file-backed store, the matter lookup and the
 * docket sheet's tracked dates.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Language-model paralegal and secretary agents.
 *
 * @category layers
 */
export * from "./DocketIntake.agents.ts"
/**
 * Graph mailbox and calendar adapters.
 *
 * @category layers
 */
export * from "./DocketIntake.graph.ts"
/**
 * Write journal, run summaries and the journaling port decorators.
 *
 * @category layers
 */
export * from "./DocketIntake.journal.ts"
/**
 * Matter lookup adapter.
 *
 * @category layers
 */
export * from "./DocketIntake.matters.ts"
/**
 * File-backed intake state and digest archive.
 *
 * @category layers
 */
export * from "./DocketIntake.store.ts"
/**
 * Tracked dates of the attorney's docket sheet, from its CSV export.
 *
 * @category layers
 */
export * from "./DocketIntake.trackedDates.ts"
/**
 * Undo of one run: plan, dry-run report and apply.
 *
 * @category utilities
 */
export * from "./DocketIntake.undo.ts"
