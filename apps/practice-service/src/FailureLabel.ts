/**
 * Safe journal labels for practice-service failures.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as HashSet from "effect/HashSet"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"

import { NoticeMailboxError } from "@beep/law-practice-use-cases/DailyNotice"
import { DocketIntakeError, DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake"
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore"
import { M365EnvError, m365AppOnlyEnvNames } from "@beep/m365"
const fieldSettings: Readonly<Record<string, string>> = {
  allowedLogins: "PRACTICE_REVIEW_HUB_ALLOWED_LOGINS",
  apiToken: "PRACTICE_REVIEW_HUB_API_TOKEN",
  claudeFolder: "PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER",
  dataDirectory: "PRACTICE_REVIEW_HUB_DATA_DIR",
  port: "PORT",
  timeZone: "PRACTICE_REVIEW_HUB_TIME_ZONE"
}

const settingNames = HashSet.fromIterable([
  ...R.values(fieldSettings),
  ...R.values(m365AppOnlyEnvNames("DOCKET_INTAKE")),
  ...R.values(m365AppOnlyEnvNames("PRACTICE_REVIEW_NOTICE")),
  "DOCKET_INTAKE_DOCKET_SHEET_CSV",
  "DOCKET_INTAKE_KG_BUNDLE_DIR",
  "DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD",
  "DOCKET_INTAKE_REVIEW_MAX_ROUNDS",
  "DOCKET_INTAKE_REVIEW_NEGATIVES",
  "DOCKET_INTAKE_START_AT",
  "DOCKET_INTAKE_STATE_DIR",
  "DOCKET_INTAKE_TIME_ZONE",
  "HOME",
  "XDG_STATE_HOME"
])

const settingLabel = (name: string) => (HashSet.has(settingNames, name) ? `settings: ${name}` : "settings")

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "invalid" })

const schemaLabel = (error: S.SchemaError) => {
  const key = formatIssue(error.issue).issues[0]?.path?.[0]
  return typeof key === "string" ? settingLabel(O.getOrElse(R.get(fieldSettings, key), () => key)) : "settings"
}

/**
 * Describe a failed operation using only known settings and bounded categories.
 *
 * **Example** (Hide an unknown error)
 *
 * ```ts
 * import * as Cause from "effect/Cause"
 * import { failureLabel } from "@/FailureLabel"
 *
 * console.log(failureLabel("delivery")(Cause.fail("private"))) // => "delivery"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const failureLabel = (fallback: "startup" | "server" | "delivery") => (cause: Cause.Cause<unknown>) =>
  O.match(Cause.findErrorOption(cause), {
    onNone: () => (Cause.hasDies(cause) ? "defect" : "interrupted"),
    onSome: (error) =>
      Match.value(error).pipe(
        Match.when(Match.instanceOf(Config.ConfigError), ({ cause }) =>
          S.isSchemaError(cause) ? schemaLabel(cause) : "settings source"
        ),
        Match.when(S.isSchemaError, schemaLabel),
        Match.when(S.is(M365EnvError), ({ setting }) => settingLabel(setting)),
        Match.when(S.is(DocketModelAccessError), ({ problem }) => `model: ${problem}`),
        Match.when(S.is(DocketIntakeError), ({ stage }) => stage),
        Match.when(S.is(ReviewItemStoreError), ({ operation }) => `store: ${operation}`),
        Match.when(S.is(NoticeMailboxError), ({ operation }) => operation),
        Match.orElse(() => fallback)
      )
  })
