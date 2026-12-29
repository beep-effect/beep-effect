import { assert, describe, it } from "@effect/vitest"

import { InvalidFaultCountError, UnknownFaultKeyError } from "@beep/test-runner"
import * as MemoryFileSystemModule from "@beep/test-runner/MemoryFileSystem"
import * as Faults from "@beep/test-runner/internal/faults"

describe("memfs entry-point exports", () => {
  it("exports the existing InvalidFaultCountError class", () => {
    assert.strictEqual(InvalidFaultCountError, MemoryFileSystemModule.InvalidFaultCountError)
  })

  it("exports the existing UnknownFaultKeyError class", () => {
    assert.strictEqual(UnknownFaultKeyError, Faults.UnknownFaultKeyError)
  })
})
