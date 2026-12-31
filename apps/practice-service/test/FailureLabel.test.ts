import { expect } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { DocketIntakeError } from "@beep/law-practice-use-cases/DocketIntake"
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore"
import { it } from "@beep/test-runner"

import { failureLabel } from "@/FailureLabel"

const UnknownField = S.Struct({ "private-sentinel": S.String })

it.effect(
  "limits journal labels to known categories even when a reason or field name contains private text",
  Effect.fnUntraced(function* () {
    const root = yield* Effect.flip(S.decodeEffect(S.NonEmptyString)(""))
    const unknownField = yield* Effect.flip(S.decodeUnknownEffect(UnknownField)({}))
    const cases: ReadonlyArray<readonly [Cause.Cause<unknown>, string]> = [
      [Cause.die(new Error("private-sentinel")), "defect"],
      [Cause.interrupt(), "interrupted"],
      [Cause.fail(DocketIntakeError.make({ stage: "store", cause: "private-sentinel" })), "store"],
      [Cause.fail(ReviewItemStoreError.make({ operation: "read", reason: "private-sentinel" })), "store: read"],
      [Cause.fail(root), "settings"],
      [Cause.fail(unknownField), "settings"]
    ]
    for (const [cause, expected] of cases) {
      expect(failureLabel("startup")(cause)).toBe(expected)
    }
  })
)
