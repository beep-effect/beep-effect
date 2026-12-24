/**
 * Server-only law-practice use-case exports (product service contracts).
 *
 * @packageDocumentation
 * @category services
 * @since 0.0.0
 */

/**
 * Daily notice: the count-only notice email, the notice-mailbox port and the
 * once-a-day notice contract.
 *
 * **Example** (Build a notice message)
 *
 * ```ts
 * import { DailyNotice } from "@beep/law-practice-use-cases/server"
 *
 * console.log(DailyNotice.noticeMessage(2).subject) // "Claude: 2 questions waiting"
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as DailyNotice from "./DailyNotice/index.ts";
/** Document identification schemas, ports and pure pipeline. @category services
 * @since 0.0.0 */
export * as DocumentIdentification from "./DocumentIdentification/index.ts";
/**
 * Mail-tagging ports, pure matter tagger, tagging job, attachment filer, and
 * undo exports.
 *
 * **Example** (Verify the tagger export)
 *
 * ```ts
 * import * as MailTagging from "@beep/law-practice-use-cases/MailTagging"
 *
 * console.log(Object.keys(MailTagging).includes("decideMatterTagging")) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as MailTagging from "./MailTagging/index.ts";
/**
 * Practice knowledge-graph MCP declaration exports.
 *
 * **Example** (Count practice KG tools)
 *
 * ```ts
 * import { PracticeKgToolkit } from "@beep/law-practice-use-cases/server"
 *
 * console.log(Object.keys(PracticeKgToolkit.tools).length) // 13
 * ```
 *
 * @category tools
 * @since 0.0.0
 */
export * from "./PracticeKg.correspondent-lookup.ts";
export * from "./PracticeKg.matter-lookup.ts";
export * from "./PracticeKg.tools.ts";
/**
 * Attorney question queue: answer submissions, typed errors, the answer-log
 * port and the queue contract.
 *
 * **Example** (Reference the question queue service)
 *
 * ```ts
 * import { QuestionQueue } from "@beep/law-practice-use-cases/server"
 *
 * console.log(QuestionQueue.QuestionQueue.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as QuestionQueue from "./QuestionQueue/index.ts";
/**
 * Workstation review hub: the tool failure, the tool envelopes, the hub
 * contract, its layer and the MCP tools.
 *
 * **Example** (List the review hub tools)
 *
 * ```ts
 * import { ReviewHub } from "@beep/law-practice-use-cases/server"
 *
 * console.log(Object.keys(ReviewHub.ReviewHubToolkit.tools).length) // 4
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as ReviewHub from "./ReviewHub/index.ts";
/**
 * Review-item store: the typed failure and the store port.
 *
 * **Example** (Reference the review-item store service)
 *
 * ```ts
 * import { ReviewItemStore } from "@beep/law-practice-use-cases/server"
 *
 * console.log(ReviewItemStore.ReviewItemStore.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as ReviewItemStore from "./ReviewItemStore/index.ts";
/**
 * Attorney review queue: typed errors, the verdict-log port and the queue
 * contract.
 *
 * **Example** (Reference the review queue service)
 *
 * ```ts
 * import { ReviewQueue } from "@beep/law-practice-use-cases/server"
 *
 * console.log(ReviewQueue.ReviewQueue.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * as ReviewQueue from "./ReviewQueue/index.ts";
/**
 * Canonical toolkit composers.
 *
 * @category tools
 * @since 0.0.0
 */
export * from "./Tools.ts";
