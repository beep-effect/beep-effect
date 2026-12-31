/**
 * The layers the commands run over: the contract, and the live services.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import type * as Layer from "effect/Layer"

import type { DocketIntakeJournal } from "@beep/law-practice-server/DocketIntake"
import type { DocketIntake, DocketIntakeStore, DocketModelAccess } from "@beep/law-practice-use-cases/DocketIntake"
import type { VerdictLogShape } from "@beep/law-practice-use-cases/ReviewQueue"
import type { M365AppOnlyConfigInput } from "@beep/m365"
import { M365 } from "@beep/m365"

import type { DocketIntakeAppConfig } from "./docket/Config.ts"
import type { DocketDryRunRecorder } from "./docket/DryRun.ts"
import { makeDocketDryRunAppLayer, makeDocketIntakeAppLayer } from "./docket/Layer.ts"
import type { ReviewHubConfig } from "./hub/Config.ts"
import { makeReviewHubServer } from "./hub/Layer.ts"

/**
 * The layers the commands run over, so that they run the same way against
 * live services and against fakes.
 *
 * **Example** (Name a wiring member)
 *
 * ```ts
 * import type { PracticeServiceWiring } from "@/Wiring"
 *
 * const member: keyof PracticeServiceWiring<never, never, never, never, never, never, never, never> = "dryRun"
 * console.log(member)
 * ```
 *
 * @category models
 */
export type PracticeServiceWiring<E1, R1, E2, R2, E3, R3, E4, R4> = {
  /** A caller-owned verdict log for all serve loops and hub retries. Omit to use the file log. */
  readonly verdictLog?: VerdictLogShape
  /** The pipeline over recording ports and a throwaway store in `directory`, for `dry-run`. */
  readonly dryRun: (options: {
    readonly config: DocketIntakeAppConfig
    readonly directory: string
    readonly initialSince: string
  }) => Layer.Layer<DocketDryRunRecorder | DocketIntake | DocketIntakeStore, E3, R3>
  /** The review hub's server over the review stores the caller provides, for `serve`. */
  readonly hub: (config: ReviewHubConfig) => Layer.Layer<never, E4, R4>
  /** The pipeline, its store, its write journal and its model check, for `poll` and `serve`. */
  readonly intake: (options: {
    readonly config: DocketIntakeAppConfig
    readonly initialSince: string
  }) => Layer.Layer<DocketIntake | DocketIntakeJournal | DocketIntakeStore | DocketModelAccess, E1, R1>
  /** One Microsoft 365 connection, for `smoke`, `undo` and the daily notice. */
  readonly mailbox: (appOnly: M365AppOnlyConfigInput) => Layer.Layer<M365, E2, R2>
}

/**
 * The live services: Microsoft 365, the Anthropic agents, the files in the
 * state and data directories, and the hub's loopback server.
 *
 * **Example** (List the wiring)
 *
 * ```ts
 * import { liveWiring } from "@/Wiring"
 *
 * console.log(Object.keys(liveWiring)) // ["dryRun", "hub", "intake", "mailbox"]
 * ```
 *
 * @category layers
 */
export const liveWiring = {
  dryRun: makeDocketDryRunAppLayer,
  hub: makeReviewHubServer,
  intake: makeDocketIntakeAppLayer,
  mailbox: M365.makeAppOnlyLiveLayer
}
