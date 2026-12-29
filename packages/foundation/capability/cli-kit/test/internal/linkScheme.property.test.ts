import { assert, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const runs = { arbitrary: fcRuns(100) }

import * as Str from "effect/String"

import { isAllowedLinkUrl } from "@beep/cli-kit/internal/linkScheme"

it.effect.prop(
  "URL scheme parsing is stable under case folding and refuses obfuscated executable schemes",
  [
    Arbitrary.schema(S.String),
    Arbitrary.schema(S.Literals(["http", "https", "mailto", "file", "vscode", "vscode-insiders"]))
  ],
  ([path, scheme]) =>
    Effect.sync(() => {
      assert.strictEqual(isAllowedLinkUrl(`${Str.toUpperCase(scheme)}:${path}`), true)
      assert.strictEqual(isAllowedLinkUrl(`j\ta v\na s\rc r i p t:${path}`), false)
      assert.strictEqual(isAllowedLinkUrl(Str.toLowerCase(`${scheme}:${path}`)), isAllowedLinkUrl(`${scheme}:${path}`))
    }),
  runs
)
