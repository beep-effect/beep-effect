import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as R from "effect/Record"

import { WorkflowCommand } from "@beep/github-commands/WorkflowCommand"

import { deliberatelyInvalid } from "./deliberatelyInvalid.ts"

describe("WorkflowCommand runtime construction", () => {
  it.effect("reflective construction creates a stateless instance and preserves static escaping", () =>
    Effect.sync(() => {
      const instance = new (deliberatelyInvalid<new () => WorkflowCommand>(WorkflowCommand))()
      assert.strictEqual(Object.getPrototypeOf(instance), WorkflowCommand.prototype)
      assert.deepStrictEqual(R.keys(instance), [])
      assert.strictEqual(
        WorkflowCommand.notice("50%\nready", { title: "API: v1,v2" }),
        "::notice title=API%3A v1%2Cv2::50%25%0Aready"
      )
    })
  )
})
