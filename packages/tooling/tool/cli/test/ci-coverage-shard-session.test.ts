import shardCoverageModule from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vitest";

const session = vi.hoisted(() => ({
  startCoverage: vi.fn((_options: { readonly isolate?: boolean }) => Promise.resolve("started")),
  takeCoverage: vi.fn((_options: { readonly isolate?: boolean }) => Promise.resolve("taken")),
  stopCoverage: vi.fn((_options: { readonly isolate?: boolean }) => Promise.resolve("stopped")),
}));

vi.mock("@vitest/coverage-v8", () => ({ default: session }));

it.effect("leaves the inspector session to the V8 module, options included", () =>
  Effect.gen(function* () {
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
