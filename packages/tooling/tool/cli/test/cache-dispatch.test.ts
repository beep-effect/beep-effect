import { Git } from "@beep/git/Git";
import { cacheCommand } from "@beep/repo-cli/commands/Cache";
import * as Runtime from "@beep/repo-cli/commands/Cache/Cache.runtime";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { afterEach, describe, expect, vi } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestConsole from "effect/testing/TestConsole";

const testLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  TestConsole.layer,
  FsUtilsLive.pipe(Layer.provide(NodeServices.layer)),
  Git.layer.pipe(Layer.provide(NodeServices.layer))
);
afterEach(() => vi.restoreAllMocks());

describe("cache command dispatch", () => {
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
