import { InvalidFaultCountError, UnknownFaultKeyError } from "@beep/test-runner";
import * as Faults from "@beep/test-runner/internal/faults";
import * as MemoryFileSystemModule from "@beep/test-runner/MemoryFileSystem";
import { assert, describe, it } from "@effect/vitest";

describe("memfs entry-point exports", () => {
  it("exports the existing InvalidFaultCountError class", () => {
    assert.strictEqual(InvalidFaultCountError, MemoryFileSystemModule.InvalidFaultCountError);
  });

  it("exports the existing UnknownFaultKeyError class", () => {
    assert.strictEqual(UnknownFaultKeyError, Faults.UnknownFaultKeyError);
  });
});
