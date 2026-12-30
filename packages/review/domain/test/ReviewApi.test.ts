import { expect, it } from "@effect/vitest"

import { Review } from "@beep/review-domain"
import { AnswerApi } from "@beep/review-domain/Answer.api"
import { QuestionsDue } from "@beep/review-domain/Question/QuestionsDue.query"
import { ReplayApi } from "@beep/review-domain/Replay.api"
import { LatestByItem } from "@beep/review-domain/ReviewBatch/LatestByItem.query"
import { OpenItems } from "@beep/review-domain/ReviewBatch/OpenItems.query"
import { SnapshotApi } from "@beep/review-domain/Snapshot.api"

it("limits each Review reader to its own named queries", () => {
  for (const api of [AnswerApi, ReplayApi, SnapshotApi]) {
    expect(api.model).toBe(Review)
    expect(api.commands).toEqual([])
  }
  expect(AnswerApi.apiName).toBe("AnswerApi")
  expect(AnswerApi.serves).toEqual([QuestionsDue])
  expect(ReplayApi.apiName).toBe("ReplayApi")
  expect(ReplayApi.serves).toEqual([OpenItems])
  expect(SnapshotApi.apiName).toBe("SnapshotApi")
  expect(SnapshotApi.serves).toEqual([OpenItems, LatestByItem])
})
