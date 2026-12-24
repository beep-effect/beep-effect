import { Git } from "@beep/git/Git";
import { CacheCommandError, cacheCommand } from "@beep/repo-cli/commands/Cache";
import * as Profile from "@beep/repo-cli/commands/Cache/Cache.profile";
import * as Runtime from "@beep/repo-cli/commands/Cache/Cache.runtime";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { afterEach, describe, expect, vi } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as TestConsole from "effect/testing/TestConsole";

const testLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  TestConsole.layer,
  FsUtilsLive.pipe(Layer.provide(NodeServices.layer)),
  Git.layer.pipe(Layer.provide(NodeServices.layer))
);
const consoleText = TestConsole.logLines.pipe(Effect.map(A.filter(P.isString)), Effect.map(A.join("\n")));
const errorText = TestConsole.errorLines.pipe(Effect.map(A.filter(P.isString)), Effect.map(A.join("\n")));
afterEach(() => vi.restoreAllMocks());

describe("cache command dispatch", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("checks and regenerates the profile only through the selected operation", () =>
      Effect.gen(function* () {
        const verify = vi.spyOn(Profile, "verifyCacheIdentityLintProfile").mockReturnValue(Effect.void);
        const write = vi.spyOn(Profile, "writeCacheIdentityLintProfile").mockReturnValue(Effect.void);
        const run = Command.runWith(cacheCommand, { version: "0.0.0" });
        yield* run(["profile"]);
        expect(verify).toHaveBeenCalledWith(process.cwd());
        expect(write).not.toHaveBeenCalled();
        yield* run(["profile", "--write"]);
        expect(verify).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(process.cwd());
        const text = yield* consoleText;
        expect(text).toContain("Identity lint candidate profile is current.");
        expect(text).toContain("Identity lint candidate profile written.");
        verify.mockReturnValue(Effect.fail(CacheCommandError.new("stale profile fixture")));
        const pipe4 = yield* run(["profile"]).pipe(Effect.isFailure);
        expect(pipe4).toBe(true);
        const errorText5 = yield* errorText;
        expect(errorText5).toContain("stale profile fixture");
      })
    );
  });

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect("forwards native arguments and reports unsuccessful native execution", () =>
      Effect.gen(function* () {
        const execute = vi.spyOn(Runtime, "runCacheRuntimeTasks").mockReturnValue(Effect.succeed(0));
        const run = Command.runWith(cacheCommand, { version: "0.0.0" });
        const args = ["run", "lint", "--filter=@beep/identity"];
        yield* run(["execute", "--", ...args]);
        expect(execute).toHaveBeenCalledWith(process.cwd(), args);
        execute.mockReturnValue(Effect.succeed(7));
        const pipe6 = yield* run(["execute", "--", ...args]).pipe(Effect.isFailure);
        expect(pipe6).toBe(true);
      })
    );
  });
});
