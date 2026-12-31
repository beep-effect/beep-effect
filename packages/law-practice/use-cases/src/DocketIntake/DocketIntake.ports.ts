/**
 * Ports of the docket intake pipeline. The pipeline owns the order of work,
 * the date policy and idempotency; each port is one outside capability with
 * no policy of its own.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as O from "effect/Option"
import * as S from "effect/Schema"

import type {
  DocketCalendarEntry,
  DocketWrittenEntry
} from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import type {
  DocketIntakeState,
  ParalegalEntry,
  ParalegalRevision,
  SecretaryReview
} from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketIntakeStage } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import type { DocketMessage, DocketSourceDocument } from "@beep/intake-domain/Docket/values/DocketMessage.value"
import type { ExtractorFieldResponse, ReviewDispute } from "@beep/intake-domain/Docket/values/DocketReview.value"
import type { MatterLookupResult } from "@beep/intake-domain/Docket/values/MatterLookupResult.value"
import type { ReviewField, ReviewFinding } from "@beep/intake-domain/Docket/values/ReviewFinding.value"
import type { TrackedDate } from "@beep/intake-domain/Docket/values/TrackedDate.value"
import { LiteralKit } from "@beep/schema"

import { $LawPracticeUseCasesId } from "../internal/LawPracticeUseCasesId.ts"

const $I = $LawPracticeUseCasesId.create("DocketIntake/DocketIntake.ports")

const DocketFaultScope = LiteralKit(["message", "service"]).pipe(
  $I.annoteSchema("DocketFaultScope", {
    description:
      "What a failed port call is about: this one message, or a provider or store that would fail any message."
  })
)

/**
 * **Details**
 *
 * `ambiguousWrite` is true only when a calendar create may or may not have
 * taken effect. The pipeline then looks the entry up by key instead of
 * creating it again. `cause` is a short technical label, never message
 * content. `scope` is `service` when the failure says nothing about the
 * message, such as a refused key or a server that does not answer. The
 * pipeline gives a message more attempts while its failures are of that kind.
 *
 * **Example** (Make a port error)
 *
 * ```ts
 * import { DocketIntakeError } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketIntakeError.make({ cause: "timeout", stage: "review" }).stage);
 * ```
 *
 * @category errors
 */
export class DocketIntakeError extends S.TaggedError<DocketIntakeError, { readonly brand: unique symbol }>(
  $I`DocketIntakeError`
)(
  "DocketIntakeError",
  {
    ambiguousWrite: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.annotateKey({ description: "Whether a create may or may not have taken effect." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    cause: S.String.annotateKey({ description: "Short technical label of the failure; never content." }),
    // decision: docket-provider-fault-gets-more-attempts-than-a-message-fault
    scope: DocketFaultScope.pipe(
      S.withConstructorDefault(Effect.succeed(DocketFaultScope.Enum.message)),
      S.annotateKey({ description: "Whether the failure is about this message or about a provider or the store." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(DocketFaultScope.Enum.message))
    ),
    stage: DocketIntakeStage.annotateKey({ description: "Stage whose port failed." })
  },
  $I.annote("DocketIntakeError", { description: "Failure of one docket intake port call." })
) {}

const DocketModelAccessProblem = LiteralKit(["rejected", "unavailable"]).pipe(
  $I.annoteSchema("DocketModelAccessProblem", {
    description: "Whether the provider refused the model key, or the model did not answer for any other reason."
  })
)

/**
 * **Details**
 *
 * `rejected` needs a person: the key is wrong, expired or not allowed to use
 * the model. `unavailable` may pass by itself, so the check is worth making
 * again. `cause` is the same short label the agents report, never prompt or
 * response text.
 *
 * **Example** (Make a rejected-key error)
 *
 * ```ts
 * import { DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const error = DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" });
 * console.log(error.problem); // "rejected"
 * ```
 *
 * @category errors
 */
export class DocketModelAccessError extends S.TaggedError<DocketModelAccessError, { readonly brand: unique symbol }>(
  $I`DocketModelAccessError`
)(
  "DocketModelAccessError",
  {
    cause: S.String.annotateKey({ description: "Short technical label of the failure; never content." }),
    problem: DocketModelAccessProblem.annotateKey({ description: "Whether the key was refused or the model is out." })
  },
  $I.annote("DocketModelAccessError", { description: "The language model behind the docket agents does not answer." })
) {}

/**
 * Port shape: whether the language model behind the agents answers at all.
 *
 * **Example** (Name the check)
 *
 * ```ts
 * import type { DocketModelAccessShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketModelAccessShape = "check";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketModelAccessShape {
  /** Ask the model one very small question, once and within a time limit. The answer itself is ignored. */
  readonly check: Effect.Effect<void, DocketModelAccessError>
}

/**
 * Port: whether the language model behind the agents answers at all.
 *
 * **Example** (Check before the first message)
 *
 * ```ts
 * import { DocketModelAccess } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const checked = DocketModelAccess.use((access) => access.check);
 * console.log(checked);
 * ```
 *
 * @category ports
 */
export class DocketModelAccess extends Context.Service<DocketModelAccess, DocketModelAccessShape>()(
  $I`DocketModelAccess`
) {}

/**
 * Port shape: read access to the watched mailbox.
 *
 * **Example** (Name a mailbox method)
 *
 * ```ts
 * import type { DocketMailboxShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketMailboxShape = "receivedSince";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketMailboxShape {
  /** Mark the message as entered, keeping every category the pipeline did not add. Best effort. */
  readonly markEntered: (message: DocketMessage) => Effect.Effect<void, DocketIntakeError>
  /** Every received message at or after the timestamp (all of them when `None`), oldest first, all pages. */
  readonly receivedSince: (since: O.Option<string>) => Effect.Effect<ReadonlyArray<DocketMessage>, DocketIntakeError>
  /** Bytes of the message's document attachments the reviewer can read. */
  readonly sourceDocuments: (
    message: DocketMessage
  ) => Effect.Effect<ReadonlyArray<DocketSourceDocument>, DocketIntakeError>
}

/**
 * Port: read access to the watched mailbox.
 *
 * **Example** (Reference the mailbox port)
 *
 * ```ts
 * import { DocketMailbox } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketMailbox.key);
 * ```
 *
 * @category ports
 */
export class DocketMailbox extends Context.Service<DocketMailbox, DocketMailboxShape>()($I`DocketMailbox`) {}

/**
 * Port shape: agent 1, the paralegal who enters a message.
 *
 * **Example** (Name the paralegal method)
 *
 * ```ts
 * import type { DocketParalegalShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketParalegalShape = "enter";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketParalegalShape {
  readonly enter: (message: DocketMessage) => Effect.Effect<ParalegalEntry, DocketIntakeError>
  /**
   * Revise or defend the disputed fields of an earlier entry. The disputes carry the fields and
   * the critic's reasons, never the values the critic read.
   */
  readonly revise: (input: {
    readonly disputes: ReadonlyArray<ReviewDispute>
    readonly message: DocketMessage
    readonly previous: ParalegalEntry
  }) => Effect.Effect<ParalegalRevision, DocketIntakeError>
}

/**
 * Port: agent 1, the paralegal who classifies a message and enters it, and
 * who revises or defends its entry when the review disputes it.
 *
 * **Example** (Reference the paralegal port)
 *
 * ```ts
 * import { DocketParalegal } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketParalegal.key);
 * ```
 *
 * @category ports
 */
export class DocketParalegal extends Context.Service<DocketParalegal, DocketParalegalShape>()($I`DocketParalegal`) {}

/**
 * Port shape: agent 2, the secretary who reviews an entry.
 *
 * **Example** (Name the secretary method)
 *
 * ```ts
 * import type { DocketSecretaryShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketSecretaryShape = "review";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketSecretaryShape {
  /** Findings on what the critic is shown of the entry: classification, title, rationale and matter references. */
  readonly critique: (input: {
    readonly documents: ReadonlyArray<DocketSourceDocument>
    readonly entry: ParalegalEntry
    readonly message: DocketMessage
  }) => Effect.Effect<ReadonlyArray<ReviewFinding>, DocketIntakeError>
  /**
   * Read the disputed fields again. The critic is told its own earlier findings on them and whether
   * the extractor revised or defended each, never the text the extractor quoted. Other fields are ignored.
   */
  readonly reread: (input: {
    readonly documents: ReadonlyArray<DocketSourceDocument>
    readonly extractorResponses: ReadonlyArray<ExtractorFieldResponse>
    readonly fields: ReadonlyArray<ReviewField>
    readonly findings: ReadonlyArray<ReviewFinding>
    readonly message: DocketMessage
  }) => Effect.Effect<SecretaryReview, DocketIntakeError>
  /** The independent first reading of the message and its source documents. */
  readonly review: (input: {
    readonly documents: ReadonlyArray<DocketSourceDocument>
    readonly entry: ParalegalEntry
    readonly message: DocketMessage
  }) => Effect.Effect<SecretaryReview, DocketIntakeError>
}

/**
 * Port: agent 2, the secretary who reviews agent 1's entry adversarially and
 * reads the mail date and response period from the source document itself.
 *
 * **Details**
 *
 * `review` is the independent first reading. `critique` lists problems with
 * what the secretary is shown of the entry, and `reread` reads disputed fields
 * again in the later rounds of the review loop.
 *
 * **Example** (Reference the secretary port)
 *
 * ```ts
 * import { DocketSecretary } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketSecretary.key);
 * ```
 *
 * @category ports
 */
export class DocketSecretary extends Context.Service<DocketSecretary, DocketSecretaryShape>()($I`DocketSecretary`) {}

/**
 * Port shape: practice-KG matter lookup.
 *
 * **Example** (Name the lookup method)
 *
 * ```ts
 * import type { DocketMatterLookupShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketMatterLookupShape = "lookup";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketMatterLookupShape {
  /** Resolve the references of one message to a matter. Never guesses between candidates. */
  readonly lookup: (references: ReadonlyArray<string>) => Effect.Effect<MatterLookupResult, DocketIntakeError>
}

/**
 * Port: practice-KG matter lookup.
 *
 * **Example** (Reference the lookup port)
 *
 * ```ts
 * import { DocketMatterLookup } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketMatterLookup.key);
 * ```
 *
 * @category ports
 */
export class DocketMatterLookup extends Context.Service<DocketMatterLookup, DocketMatterLookupShape>()(
  $I`DocketMatterLookup`
) {}

/**
 * Port shape: the tracked dates on the attorney's docket sheet.
 *
 * **Example** (Name the tracked dates method)
 *
 * ```ts
 * import type { DocketTrackedDatesShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketTrackedDatesShape = "forDockets";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketTrackedDatesShape {
  /** Every tracked date the sheet lists for these dockets; empty when it lists none. */
  readonly forDockets: (dockets: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<TrackedDate>, DocketIntakeError>
}

/**
 * Port: read-only access to the tracked dates on the attorney's docket sheet.
 *
 * **Details**
 *
 * The port is optional. When no layer provides it the pipeline does no
 * cross-check and adds no flag; when it fails the entry is flagged
 * `tracked-dates-unavailable` and is written all the same. Nothing is ever
 * written to the sheet.
 *
 * **Example** (Reference the tracked dates port)
 *
 * ```ts
 * import { DocketTrackedDates } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketTrackedDates.key);
 * ```
 *
 * @category ports
 */
export class DocketTrackedDates extends Context.Service<DocketTrackedDates, DocketTrackedDatesShape>()(
  $I`DocketTrackedDates`
) {}

/**
 * Port shape: the attorney's calendar.
 *
 * **Example** (Name a calendar method)
 *
 * ```ts
 * import type { DocketCalendarShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketCalendarShape = "findByKey";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketCalendarShape {
  /** Create the entry. Fails with `ambiguousWrite` when the outcome is unknown; never retries a create itself. */
  readonly create: (entry: DocketCalendarEntry) => Effect.Effect<DocketWrittenEntry, DocketIntakeError>
  /** The entry already carrying this idempotency key, if one exists. */
  readonly findByKey: (key: string) => Effect.Effect<O.Option<DocketWrittenEntry>, DocketIntakeError>
}

/**
 * Port: the attorney's calendar, the system of record.
 *
 * **Example** (Reference the calendar port)
 *
 * ```ts
 * import { DocketCalendar } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketCalendar.key);
 * ```
 *
 * @category ports
 */
export class DocketCalendar extends Context.Service<DocketCalendar, DocketCalendarShape>()($I`DocketCalendar`) {}

/**
 * Port shape: durable intake state.
 *
 * **Example** (Name a store method)
 *
 * ```ts
 * import type { DocketIntakeStoreShape } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * const method: keyof DocketIntakeStoreShape = "save";
 * console.log(method);
 * ```
 *
 * @category ports
 */
export interface DocketIntakeStoreShape {
  /** The saved state, or empty state when nothing has been saved. */
  readonly load: Effect.Effect<DocketIntakeState, DocketIntakeError>
  /** Replace the saved state atomically. */
  readonly save: (state: DocketIntakeState) => Effect.Effect<void, DocketIntakeError>
}

/**
 * Port: durable intake state (cursor and ledger).
 *
 * **Example** (Reference the store port)
 *
 * ```ts
 * import { DocketIntakeStore } from "@beep/law-practice-use-cases/DocketIntake";
 *
 * console.log(DocketIntakeStore.key);
 * ```
 *
 * @category ports
 */
export class DocketIntakeStore extends Context.Service<DocketIntakeStore, DocketIntakeStoreShape>()(
  $I`DocketIntakeStore`
) {}
