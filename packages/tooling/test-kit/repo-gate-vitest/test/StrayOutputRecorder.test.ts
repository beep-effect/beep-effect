// Ported from vitest-agent packages/sdk/__test__/stray-output.test.ts at 1cf1ab94 (MIT).
import { StrayOutput } from "@beep/gate-report/StrayOutput";
import { readStrayOutput, STRAY_OUTPUT_SOURCE } from "@beep/repo-gate-vitest/internal/StrayOutputRecorder";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as O from "effect/Option";

describe("readStrayOutput", () => {
  const stray = StrayOutput.make({ total: 1, stdout: 1, stderr: 0, bytes: 2, samples: [] });

  it("reads the source a capture published on the logger", () => {
    assertSome(readStrayOutput({ [STRAY_OUTPUT_SOURCE]: { snapshot: () => stray } }), stray);
    assertSome(readStrayOutput({ [STRAY_OUTPUT_SOURCE]: { snapshot: () => O.some(stray) } }), stray);
  });

  it("is none when nothing was published, or the source is unusable", () => {
    assertNone(readStrayOutput({}));
    assertNone(readStrayOutput(undefined));
    assertNone(readStrayOutput({ [STRAY_OUTPUT_SOURCE]: { snapshot: "no" } }));
    assertNone(readStrayOutput({ [STRAY_OUTPUT_SOURCE]: { snapshot: () => ({ not: "stray" }) } }));
    assertNone(
      readStrayOutput({
        [STRAY_OUTPUT_SOURCE]: {
          snapshot: () => {
            throw new TypeError("broken source");
          },
        },
      })
    );
  });
});
