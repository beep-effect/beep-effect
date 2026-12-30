import { assert, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const runs = { arbitrary: fcRuns(100) }

import { pipe } from "effect/Function"
import * as Str from "effect/String"

import { Doc } from "@beep/cli-kit/Doc"
import { Render } from "@beep/cli-kit/Render"
import { sanitize } from "@beep/cli-kit/internal/Fmt"
import { renderGithubLog } from "@beep/cli-kit/internal/renderGithubLog"
import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer"

const ctx = Render.contextOf({ audience: "agent" })
it.effect.prop(
  "renderGithubLog: verbatim rendering is idempotent through its line parser and preserves sanitized whitespace",
  [Arbitrary.schema(S.String)],
  ([text]) =>
    Effect.sync(() => {
      const input = `prefix ${text} suffix`
      const once = renderGithubLog([Doc.verbatim(input)], ctx)
      const lines = pipe(sanitize(input), Str.replace(/\r\n|\r/g, "\n"), Str.split("\n"))
      assert.strictEqual(renderGithubLog([Doc.verbatim(once)], ctx), once)
      assert.strictEqual(
        once,
        A.join(A.flatMap(lines, CommandNeutralizer.lines), "\n"),
        "github-log neutralization is a separate, intentional normalization of untrusted commands"
      )
      assert.deepStrictEqual(
        Str.split(once, "\n"),
        Str.split(renderGithubLog([Doc.verbatim(pipe(once, Str.split("\n"), A.join("\n")))], ctx), "\n")
      )
    }),
  runs
)

it.effect.prop(
  "GitHub log rendering neutralizes arbitrary command payloads without changing their visible content",
  [Arbitrary.schema(S.String)],
  ([payload]) =>
    Effect.sync(() => {
      const input = `::error::${payload}\ntext ##[warning]${payload} suffix`
      const once = renderGithubLog([Doc.verbatim(input)], ctx)
      const lines = pipe(sanitize(input), Str.replace(/\r\n|\r/g, "\n"), Str.split("\n"))
      assert.strictEqual(once, A.join(A.flatMap(lines, CommandNeutralizer.lines), "\n"))
      assert.strictEqual(renderGithubLog([Doc.verbatim(once)], ctx), once)
    }),
  runs
)
