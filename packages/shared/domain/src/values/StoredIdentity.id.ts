import { IdentityAuthority } from "@beep/identity/Authority"

const stored = <const N extends string, const T extends string>(namespace: N, title: T) => {
  const path: `${N}/${T}` = `${namespace}/${title}`
  const identifier: `@beep/${N}/${T}` = `@beep/${path}`
  return {
    schemaId: Symbol.for(identifier),
    identifier,
    iri: `${IdentityAuthority}${path}`,
    curie: `beep:${path}`,
    title
  } as const
}

/**
 * Original annotations of the four values moved out of law practice.
 *
 * **Example** (Read the stored matter identifier)
 *
 * ```ts
 * import { StoredIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredIdentity.MatterId.identifier)
 * // "@beep/law-practice-domain/identity/LawPractice/LawPracticeMatterId"
 * ```
 *
 * @category constants
 */
export const StoredIdentity = {
  CalendarDate: stored("law-practice-domain/values/CalendarDate/CalendarDate.model", "CalendarDate"),
  MatterId: stored("law-practice-domain/identity/LawPractice", "LawPracticeMatterId"),
  KgAttributionSource: stored("law-practice-domain/values/KgAttributionSource", "KgAttributionSource"),
  PracticeKgEpistemicStatus: stored("law-practice-domain/values/PracticeKgEpistemicStatus", "PracticeKgEpistemicStatus")
} as const

/**
 * Names recorded by the original matter wall and lookup services.
 *
 * **Example** (Read the system service key)
 *
 * ```ts
 * import { StoredMatterIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredMatterIdentity.PracticeKgMatterLookup)
 * // "@beep/law-practice-use-cases/PracticeKg.matter-lookup/PracticeKgMatterLookup"
 * ```
 *
 * @category constants
 */
export const StoredMatterIdentity = {
  LawPrincipalId: stored("law-practice-domain/values/MatterScope/MatterScope.model", "LawPrincipalId"),
  MatterAccessKind: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MatterAccessKind"),
  PracticeKgFamilyKey: stored("law-practice-domain/values/MatterScope/MatterScope.model", "PracticeKgFamilyKey"),
  MailFolderBinding: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MailFolderBinding"),
  MailFolderBindings: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MailFolderBindings"),
  MatterScope: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MatterScope"),
  MatterGrant: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MatterGrant"),
  MatterScopeBindsAKey: stored("law-practice-domain/values/MatterScope/MatterScope.model", "MatterScopeBindsAKey"),
  MatterUnique: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "MatterUnique"),
  MatterAmbiguous: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "MatterAmbiguous"),
  MatterSuggested: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "MatterSuggested"),
  MatterNotFound: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "MatterNotFound"),
  MatterLookupResult: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "MatterLookupResult"),
  PracticeKgProvenanceKind: stored("law-practice-domain/values/PracticeKgProvenanceKind", "PracticeKgProvenanceKind"),
  KgNodeKind: stored("law-practice-domain/values/KgNodeKind", "KgNodeKind"),
  KgEdgePredicate: stored("law-practice-domain/values/KgEdgePredicate", "KgEdgePredicate"),
  GrantedScopes: stored("law-practice-use-cases/MatterWall/MatterWall.values", "GrantedScopes"),
  MatterDenialReason: stored("law-practice-use-cases/MatterWall/MatterWall.values", "MatterDenialReason"),
  MatterAccess: stored("law-practice-use-cases/MatterWall/MatterWall.values", "MatterAccess"),
  PracticeKgMatterReferenceHit: stored("law-practice-server/PracticeKg.matters", "PracticeKgMatterReferenceHit"),
  PracticeKgPathEvidence: stored("law-practice-use-cases/PracticeKg.matter-references", "PracticeKgPathEvidence"),
  PracticeKgMatterLookupRequest: stored(
    "law-practice-use-cases/PracticeKg.matter-lookup",
    "PracticeKgMatterLookupRequest"
  ),
  PracticeKgMatterLookupError: stored("law-practice-use-cases/PracticeKg.matter-lookup", "PracticeKgMatterLookupError"),
  PracticeKgMatterMatchedOn: stored("law-practice-use-cases/PracticeKg.matter-lookup", "PracticeKgMatterMatchedOn"),
  PracticeKgMatterResolution: stored("law-practice-use-cases/PracticeKg.matter-lookup", "PracticeKgMatterResolution"),
  PracticeKgMatterDocket: stored("law-practice-use-cases/PracticeKg.matter-lookup", "PracticeKgMatterDocket"),
  PracticeKgMatter: stored("law-practice-use-cases/PracticeKg.matter-lookup", "PracticeKgMatter"),
  PracticeKgMatterLookupResult: stored(
    "law-practice-use-cases/PracticeKg.matter-lookup",
    "PracticeKgMatterLookupResult"
  ),
  PracticeKgMatterLookup: "@beep/law-practice-use-cases/PracticeKg.matter-lookup/PracticeKgMatterLookup"
} as const

/**
 * Identifiers retained by Intake when decoding existing docket records.
 *
 * **Example** (Read the original deadline name)
 *
 * ```ts
 * import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredDeadlineIdentity.DocketDueDate.title) // "DocketDueDate"
 * ```
 *
 * @category constants
 */
export const StoredDeadlineIdentity = {
  TrackedDateType: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "TrackedDateType"),
  TrackedDate: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "TrackedDate"),
  DocketCandidateDateSource: stored(
    "law-practice-use-cases/DocketIntake/DocketIntake.schemas",
    "DocketCandidateDateSource"
  ),
  DocketCandidateDate: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketCandidateDate"),
  PositiveCount: stored("law-practice-domain/values/DocketDeadline/DocketDeadline.model", "PositiveCount"),
  DocketResponsePeriodUnit: stored(
    "law-practice-domain/values/DocketDeadline/DocketDeadline.model",
    "DocketResponsePeriodUnit"
  ),
  DocketResponsePeriod: stored(
    "law-practice-domain/values/DocketDeadline/DocketDeadline.model",
    "DocketResponsePeriod"
  ),
  DocketDueDateBasis: stored("law-practice-domain/values/DocketDeadline/DocketDeadline.model", "DocketDueDateBasis"),
  DocketDueDate: stored("law-practice-domain/values/DocketDeadline/DocketDeadline.model", "DocketDueDate"),
  DocketDueDateCandidates: stored(
    "law-practice-domain/values/DocketDeadline/DocketDeadline.model",
    "DocketDueDateCandidates"
  ),
  DocketReminderRung: stored("law-practice-domain/values/DocketDeadline/DocketDeadline.model", "DocketReminderRung"),
  DocketReminderLadder: stored(
    "law-practice-domain/values/DocketDeadline/DocketDeadline.model",
    "DocketReminderLadder"
  ),
  DocketCategory: stored("law-practice-domain/values/DocketDeadline/DocketDeadline.model", "DocketCategory")
} as const

/**
 * Original annotation names for messages, attachments and calendar entries in Intake.
 *
 * **Example** (Read the stored message title)
 *
 * ```ts
 * import { StoredMailboxIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredMailboxIdentity.DocketMessage.title) // "DocketMessage"
 * ```
 *
 * @category constants
 */
export const StoredMailboxIdentity = {
  DocketEntryFlag: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketEntryFlag"),
  DocketEntryKind: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketEntryKind"),
  DocketCalendarEntry: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketCalendarEntry"),
  DocketWrittenEntry: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketWrittenEntry"),
  DocketAttachmentRef: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketAttachmentRef"),
  DocketSourceFolder: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketSourceFolder"),
  DocketMessage: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketMessage"),
  DocketSourceDocument: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketSourceDocument")
} as const

/**
 * Original docket review identities for findings and their text-free traces.
 *
 * **Example** (Read the stored trace title)
 *
 * ```ts
 * import { StoredFindingIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredFindingIdentity.ReviewFindingTrace.title) // "ReviewFindingTrace"
 * ```
 *
 * @category constants
 */
export const StoredFindingIdentity = {
  ReviewField: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewField"),
  ReviewFindingSeverity: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewFindingSeverity"),
  ReviewFinding: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewFinding"),
  ReviewFindingTrace: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewFindingTrace")
} as const

/**
 * Stored identities for docket checks, review rounds and verdicts.
 *
 * **Example** (Identify a historical check)
 *
 * ```ts
 * import { StoredAssessmentIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredAssessmentIdentity.DeterministicCheckV1.title) // "DeterministicCheckV1"
 * ```
 *
 * @category constants
 */
export const StoredAssessmentIdentity = {
  ReviewRoundDraft: stored("law-practice-use-cases/DocketIntake/DocketReview.policy", "ReviewRoundDraft"),
  ReviewDecisionInput: stored("law-practice-use-cases/DocketIntake/DocketReview.policy", "ReviewDecisionInput"),
  RereadMerge: stored("law-practice-use-cases/DocketIntake/DocketReview.policy", "RereadMerge"),
  DeterministicCheckName: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "DeterministicCheckName"),
  ReviewSide: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewSide"),
  DeterministicCheckUnknownReason: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckUnknownReason"
  ),
  DeterministicCheckPassed: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckPassed"
  ),
  DeterministicCheckFailed: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckFailed"
  ),
  DeterministicCheckUnknown: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckUnknown"
  ),
  DeterministicCheckResult: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckResult"
  ),
  DeterministicCheckProvenance: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckProvenance"
  ),
  DeterministicCheck: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "DeterministicCheck"),
  DeterministicCheckV1: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "DeterministicCheckV1"),
  DeterministicCheckFromV1: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "DeterministicCheckFromV1"
  ),
  StoredDeterministicCheck: stored(
    "law-practice-use-cases/DocketIntake/DocketReview.schemas",
    "StoredDeterministicCheck"
  ),
  FieldAgreement: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "FieldAgreement"),
  ExtractorFieldAction: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ExtractorFieldAction"),
  ExtractorFieldResponse: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ExtractorFieldResponse"),
  ReviewDispute: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewDispute"),
  ReviewSourceText: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewSourceText"),
  ReviewEvidence: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewEvidence"),
  ReviewTerminalStatus: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewTerminalStatus"),
  ReviewMaxRounds: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewMaxRounds"),
  ReviewRoundTrace: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewRoundTrace"),
  ReviewVerdict: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "ReviewVerdict"),
  DocketReviewConfig: stored("law-practice-use-cases/DocketIntake/DocketReview.schemas", "DocketReviewConfig")
} as const

/**
 * Stored identities for docket readings, outcomes and resumable ledger records.
 *
 * **Example** (Identify a saved review round)
 *
 * ```ts
 * import { StoredLedgerIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredLedgerIdentity.ReviewRound.title) // "ReviewRound"
 * ```
 *
 * @category constants
 */
export const StoredLedgerIdentity = {
  DocketEntered: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketEntered"),
  DocketIntakeOutcome: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketIntakeOutcome"),
  DocketIntakeStage: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketIntakeStage"),
  DocketIntakeState: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketIntakeState"),
  DocketLedgerRecord: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketLedgerRecord"),
  DocketNeedsReview: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketNeedsReview"),
  DocketNeedsReviewReason: stored(
    "law-practice-use-cases/DocketIntake/DocketIntake.schemas",
    "DocketNeedsReviewReason"
  ),
  DocketReviewProgress: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "DocketReviewProgress"),
  IntakeFailed: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "IntakeFailed"),
  NotDocketItem: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "NotDocketItem"),
  ParalegalDocketEntry: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "ParalegalDocketEntry"),
  ParalegalEntry: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "ParalegalEntry"),
  ParalegalNotDocketItem: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "ParalegalNotDocketItem"),
  ParalegalRevision: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "ParalegalRevision"),
  ReviewRound: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "ReviewRound"),
  SecretaryReview: stored("law-practice-use-cases/DocketIntake/DocketIntake.schemas", "SecretaryReview")
} as const

/**
 * Schema identities used by existing practice questions and their answer log.
 *
 * **Example** (Read the answer state title)
 *
 * ```ts
 * import { StoredQuestionIdentity } from "@beep/shared-domain/identity/StoredIdentity"
 *
 * console.log(StoredQuestionIdentity.AnswerState.title) // "AnswerState"
 * ```
 *
 * @category constants
 */
export const StoredQuestionIdentity = {
  AnswerState: stored("law-practice-domain/values/AnswerRow/AnswerRow.model", "AnswerState"),
  QuestionOptionId: stored("law-practice-domain/values/Question/Question.model", "QuestionOptionId")
} as const
