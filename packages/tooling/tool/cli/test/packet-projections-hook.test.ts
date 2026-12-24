import * as NodeURL from "node:url";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

const hookPath = NodeURL.fileURLToPath(new URL("../../../../../.claude/hooks/packet-projections.sh", import.meta.url));
const projectionCalls = "run beep goals index --write\nrun beep explore atlas --write\n";
const LOCK = "lock\n";
const matchingStamp = new Bun.CryptoHasher("sha256").update(LOCK).digest("hex");
const cloudEnvironments = [{ CLAUDE_CODE_REMOTE: "true" }, { BEEP_AGENT_HOST: "cloud" }];
const skipped = { calls: "", exitCode: 0, stderr: "", stdout: "" };
const ran = { ...skipped, calls: projectionCalls };
const failureLines =
  "[packet-projections] `bun run beep goals index --write` failed (exit 1); run it to see the error.\n" +
  "[packet-projections] `bun run beep explore atlas --write` failed (exit 1); run it to see the error.\n";

it.layer(NodeServices.layer, { timeout: "30 seconds" })("packet projections SessionStart hook", (it) => {
  const runHook = Effect.fn("PacketProjectionsHookTest.runHook")(function* (options: {
    readonly dependencies: boolean;
    readonly stubExit: number;
    readonly env?: Readonly<Record<string, string>>;
    readonly stamp?: string;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-packet-projections-test-" });
    const repo = path.join(root, "repo");
    const bin = path.join(root, "bin");
    const log = path.join(root, "bun-calls.log");
    yield* fs.makeDirectory(repo, { recursive: true });
    yield* fs.makeDirectory(bin, { recursive: true });
    yield* fs.writeFileString(log, "");
    if (options.dependencies) {
      yield* fs.makeDirectory(path.join(repo, "node_modules", "effect"), { recursive: true });
    }
    yield* fs.writeFileString(path.join(repo, "bun.lock"), LOCK);
    if (options.stamp !== undefined) {
      yield* fs.writeFileString(path.join(repo, "node_modules/.beep-cloud-bootstrap.lock.sha256"), options.stamp);
    }
    const stub = path.join(bin, "bun");
    yield* fs.writeFileString(stub, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$STUB_LOG"\nexit ${options.stubExit}\n`);
    yield* fs.chmod(stub, 0o755);

    const result = Bun.spawnSync(["bash", hookPath], {
      cwd: root,
      env: { CLAUDE_PROJECT_DIR: repo, HOME: root, PATH: `${bin}:/usr/bin:/bin`, STUB_LOG: log, ...options.env },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      calls: yield* fs.readFileString(log),
      exitCode: result.exitCode,
      stderr: result.stderr.toString(),
      stdout: result.stdout.toString(),
    };
  });

  it.effect("skips both projection commands when node_modules/effect is absent", () =>
    Effect.gen(function* () {
      const result = yield* runHook({ dependencies: false, stubExit: 0 });
      expect(result).toStrictEqual({ calls: "", exitCode: 0, stderr: "", stdout: "" });
    })
  );

  it.effect("runs both projection commands when dependencies are installed", () =>
    Effect.gen(function* () {
      const result = yield* runHook({ dependencies: true, stubExit: 0 });
      expect(result).toStrictEqual({ calls: projectionCalls, exitCode: 0, stderr: "", stdout: "" });
    })
  );

  it.effect("prints one line per failed command and stays non-blocking", () =>
    Effect.gen(function* () {
      const result = yield* runHook({ dependencies: true, stubExit: 1 });
      expect(result).toStrictEqual({ calls: projectionCalls, exitCode: 0, stderr: "", stdout: failureLines });
    })
  );

  it.effect("skips in cloud while the bootstrap lock stamp is missing or differs from bun.lock", () =>
    Effect.gen(function* () {
      for (const env of cloudEnvironments) {
        const unstamped = yield* runHook({ dependencies: true, stubExit: 0, env });
        expect(unstamped).toStrictEqual(skipped);
        const mismatched = yield* runHook({ dependencies: true, stubExit: 0, env, stamp: "stale" });
        expect(mismatched).toStrictEqual(skipped);
      }
    })
  );

  it.effect("runs in cloud once the bootstrap lock stamp matches bun.lock", () =>
    Effect.gen(function* () {
      for (const env of cloudEnvironments) {
        const matched = yield* runHook({ dependencies: true, stubExit: 0, env, stamp: matchingStamp });
        expect(matched).toStrictEqual(ran);
      }
    })
  );

  it.effect("ignores a mismatched stamp outside cloud", () =>
    Effect.gen(function* () {
      const local = yield* runHook({ dependencies: true, stubExit: 0, stamp: "stale" });
      expect(local).toStrictEqual(ran);
    })
  );
});
