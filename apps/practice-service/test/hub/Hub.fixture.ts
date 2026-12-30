/**
 * Platform services of the hub tests: the real file system and paths, since
 * the stores under test are files in a temporary directory.
 *
 * @since 0.0.0
 */

import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as S from "effect/Schema"
import type { CallToolResult } from "effect/ai/McpSchema"
import { TextContent } from "effect/ai/McpSchema"

/** The Bun file system and path services. */
export const Platform = Layer.merge(BunFileSystem.layer, BunPath.layer)

const decodeRawToolResponse = S.decodeEffect(S.fromJsonString(S.Unknown))

/** Decode the only text block in a failed hub response. */
export const hubError = Effect.fn("test.hubError")(function* (response: CallToolResult) {
  expect(response.isError).toBe(true)
  expect(response.content).toHaveLength(1)
  const content = yield* Effect.fromOption(A.findFirst(response.content, S.is(TextContent)))
  return yield* decodeRawToolResponse(content.text)
})

/** Check the complete public error returned when a verdict append fails. */
export const expectVerdictStoreUnavailable = Effect.fn("test.unavailable")(function* (response: CallToolResult) {
  const error = yield* hubError(response)
  expect(error).toStrictEqual({
    code: "store-unavailable",
    message: "The review store failed to append (VerdictLogError)."
  })
})
