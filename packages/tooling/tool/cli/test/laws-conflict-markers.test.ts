import * as Command from "effect/cli/Command"

import { lawsCommand } from "@beep/repo-cli/test/Laws"
import { it } from "@beep/test-runner"

import { NodeTestLayer } from "./support/CommandTest.ts"

it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  it.effect("refuses unresolved conflicts in this checkout", () =>
    Command.runWith(lawsCommand, { version: "0.0.0" })(["conflict-markers", "--check"])
  )
})
