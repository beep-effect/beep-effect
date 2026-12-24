import * as NodeURL from "node:url";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";

const hookPath = NodeURL.fileURLToPath(new URL("../../../../../.claude/hooks/install-guard.sh", import.meta.url));

const PATCHED = "Version 7.1.0-beta+effect-tsgo.0.74.4 (tsrs 7.1.0-beta.tsrs8, microsoft/TypeScript@3e9236361fa9)";
const STOCK = "Version 7.1.0-beta (tsrs 7.1.0-beta.tsrs8, microsoft/TypeScript@3e9236361fa9)";
const ROOT_MANIFEST = `{
  "catalog": {
    "@effect/tsgo": "0.74.4",
    "effect": "4.2.1",
    "tsrs": "7.1.0-beta.tsrs8"
  },
  "dependencies": {
    "effect": "catalog:"
  }
}
`;
const CLI_MANIFEST = `{
  "dependencies": {
    "@beep/gate-report": "workspace:^",
    "@beep/git": "workspace:^",
    "effect": "catalog:"
  }
}
`;
const silent = { exitCode: 0, stderr: "", stdout: "" };
const warning = (problem: string, repair: string) => ({
  exitCode: 0,
  stderr: "",
  stdout: `[install-guard] ${problem}. On a trusted branch, run \`${repair}\` before any beep command or type check.\n`,
});

it.layer(NodeServices.layer, { timeout: "30 seconds" })("install guard SessionStart hook", (it) => {
  const runHook = Effect.fn("InstallGuardHookTest.runHook")(function* (options: {
    readonly compiler?: string;
    readonly effectVersion?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly links?: ReadonlyArray<string>;
    readonly modules?: boolean;
    readonly stamps?: Readonly<Record<string, string>>;
    readonly tools?: Readonly<Record<string, string>>;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const repo = yield* fs.makeTempDirectoryScoped({ prefix: "beep-install-guard-test-" });
    const write = Effect.fnUntraced(function* (file: string, content: string) {
      const target = path.join(repo, file);
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      yield* fs.writeFileString(target, content);
      return target;
    });
    yield* write("package.json", ROOT_MANIFEST);
    yield* write("bun.lock", "lock\n");
    yield* write("packages/tooling/tool/cli/package.json", CLI_MANIFEST);
    if (options.modules !== false) {
      yield* write("node_modules/effect/package.json", `{ "version": "${options.effectVersion ?? "4.2.1"}" }`);
      yield* write("node_modules/@effect/tsgo/package.json", '{ "version": "0.74.4" }');
      yield* write("node_modules/tsrs/package.json", '{ "version": "7.1.0-beta.tsrs8" }');
      yield* Effect.forEach(
        options.links ?? ["@beep/gate-report", "@beep/git"],
        (link) => write(`node_modules/${link}/package.json`, "{}"),
        { concurrency: 1, discard: true }
      );
      const tsrs = yield* write("node_modules/.bin/tsrs", `#!/bin/sh\necho '${options.compiler ?? PATCHED}'\n`);
      yield* fs.chmod(tsrs, 0o755);
      yield* Effect.forEach(
        R.toEntries(options.stamps ?? {}),
        ([name, content]) => write(`node_modules/.beep-cloud-bootstrap.${name}.sha256`, content),
        { concurrency: 1, discard: true }
      );
    }
    yield* Effect.forEach(
      R.toEntries(options.tools ?? {}),
      ([name, script]) =>
        write(`bin/${name}`, `#!/bin/sh\n${script}\n`).pipe(Effect.flatMap((tool) => fs.chmod(tool, 0o755))),
      { concurrency: 1, discard: true }
    );
    const result = Bun.spawnSync(["bash", hookPath], {
      cwd: repo,
      env: { CLAUDE_PROJECT_DIR: repo, HOME: repo, PATH: `${path.join(repo, "bin")}:/usr/bin:/bin`, ...options.env },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    return { exitCode: result.exitCode, stderr: result.stderr.toString(), stdout: result.stdout.toString() };
  });

  it.effect("prints nothing when versions, workspace links and the compiler patch all match", () =>
    Effect.gen(function* () {
      const healthy = yield* runHook({});
      expect(healthy).toStrictEqual(silent);
    })
  );

  it.effect("names the stale package and the install command", () =>
    Effect.gen(function* () {
      const stale = yield* runHook({ effectVersion: "4.1.0" });
      expect(stale).toStrictEqual(
        warning("stale install: effect is 4.1.0, package.json pins 4.2.1", "bun install --frozen-lockfile")
      );
    })
  );

  it.effect("names the first missing workspace link of the CLI", () =>
    Effect.gen(function* () {
      const unlinked = yield* runHook({ links: ["@beep/git"] });
      expect(unlinked).toStrictEqual(
        warning(
          "stale install: 1 workspace link(s) of the beep CLI missing, first @beep/gate-report",
          "bun install --frozen-lockfile"
        )
      );
    })
  );

  it.effect("reports a stock compiler with the prepare command", () =>
    Effect.gen(function* () {
      const stock = yield* runHook({ compiler: STOCK });
      expect(stock).toStrictEqual(
        warning(
          "the typecheck compiler lacks the +effect-tsgo.0.74.4 patch and can pass code that fails in CI",
          "bun run prepare"
        )
      );
    })
  );

  it.effect("reports a checkout without node_modules", () =>
    Effect.gen(function* () {
      const uninstalled = yield* runHook({ modules: false });
      expect(uninstalled).toStrictEqual(warning("dependencies are not installed", "bun install --frozen-lockfile"));
    })
  );

  it.effect("stays silent in cloud until both bootstrap stamps are in place, then reports", () =>
    Effect.gen(function* () {
      const env = { CLAUDE_CODE_REMOTE: "true" };
      const lock = new Bun.CryptoHasher("sha256").update("lock\n").digest("hex");
      const installing = yield* runHook({ compiler: STOCK, env });
      expect(installing).toStrictEqual(silent);
      const patching = yield* runHook({ compiler: STOCK, env, stamps: { lock } });
      expect(patching).toStrictEqual(silent);
      const finished = yield* runHook({ compiler: STOCK, env, stamps: { lock, prepare: "done" } });
      expect(finished.stdout).toContain("bun run prepare");
    })
  );

  it.effect("hashes the lockfile with shasum where sha256sum is unavailable", () =>
    Effect.gen(function* () {
      const reported = yield* runHook({
        compiler: STOCK,
        env: { CLAUDE_CODE_REMOTE: "true" },
        stamps: { lock: "portable", prepare: "done" },
        tools: { sha256sum: "exit 127", shasum: "echo 'portable  bun.lock'" },
      });
      expect(reported.stdout).toContain("bun run prepare");
    })
  );
});
