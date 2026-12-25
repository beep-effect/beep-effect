import shardCoverageModule from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider";
import { expect, it } from "@effect/vitest";
import v8CoverageModule from "@vitest/coverage-v8";
import * as Effect from "effect/Effect";
import { vi } from "vitest";

const acquireSessionSpies = Effect.acquireRelease(
  Effect.sync(() => ({
    startCoverage: vi.spyOn(v8CoverageModule, "startCoverage").mockResolvedValueOnce("started"),
    takeCoverage: vi.spyOn(v8CoverageModule, "takeCoverage").mockResolvedValueOnce("taken"),
    stopCoverage: vi.spyOn(v8CoverageModule, "stopCoverage").mockResolvedValueOnce("stopped"),
  })),
  (session) =>
    Effect.sync(() => {
      session.startCoverage.mockRestore();
      session.takeCoverage.mockRestore();
      session.stopCoverage.mockRestore();
    })
);

it.effect("leaves the inspector session to the V8 module, options included", () =>
  Effect.gen(function* () {
    const session = yield* acquireSessionSpies;
    const options = {
      isolate: false,
      autoAttachSubprocess: false,
      reportsDirectory: "coverage",
      coverageFilesDirectory: "coverage/.tmp",
    };
    const results = yield* Effect.promise(() =>
      Promise.all([
        shardCoverageModule.startCoverage?.(options),
        shardCoverageModule.takeCoverage?.(options),
        shardCoverageModule.stopCoverage?.(options),
      ])
    );
    expect(results).toEqual(["started", "taken", "stopped"]);
    expect(session.startCoverage).toHaveBeenCalledExactlyOnceWith(options);
    expect(session.takeCoverage).toHaveBeenCalledExactlyOnceWith(options);
    expect(session.stopCoverage).toHaveBeenCalledExactlyOnceWith(options);
  })
);
