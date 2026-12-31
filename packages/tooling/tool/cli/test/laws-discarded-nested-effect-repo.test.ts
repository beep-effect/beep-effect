import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { lawsCommand } from "@beep/repo-cli/test/Laws"
import { it } from "@beep/test-runner"

import { NodeTestLayer } from "./support/CommandTest.ts"

const run = Command.runWith(lawsCommand, { version: "0.0.0" })

it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  it.effect(
    "refuses discarded nested Effects in this checkout",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(run(["discarded-nested-effect", "--check"]))
      const lines = yield* TestConsole.logLines
      if (A.isReadonlyArrayEmpty(lines)) return yield* exit
      expect(Exit.isSuccess(exit), A.join(A.map(lines, String), "\n")).toBe(true)
    })
  )
})
