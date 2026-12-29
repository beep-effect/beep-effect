import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { linkReferences } from "@beep/repo-cli/commands/Worktree";
import { provideScopedLayer } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const writeExecutable = Effect.fn("WorktreeTest.writeExecutable")(function* (file: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(file, content);
  yield* fs.chmod(file, 0o755);
});

const fixture = Effect.fn("WorktreeTest.fixture")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-refs-test-" });
  const owner = path.join(temp, "owner");
  const root = path.join(temp, "references");
  const home = path.join(temp, "home");
  const bin = path.join(temp, "bin");
  for (const directory of [owner, root, home, bin]) yield* fs.makeDirectory(directory, { recursive: true });
  return { fs, path, temp, owner, root, home, bin };
});

const testPlatform = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(provideScopedLayer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

it.effect("warns once when machine-tools cannot start", () =>
  linkReferences("/checkout", "/new worktree").pipe(
    provideScopedLayer(
      ScriptedSpawner.make(() =>
        PlatformError.badArgument({ description: "missing executable", method: "spawn", module: "ChildProcess" })
      ).layer
    ),
    Effect.map((lines) => expect(lines).toEqual(["warning: could not run machine-tools refs provision."])),
    testPlatform
  )
);

it.effect("warns once when reference provisioning fails", () =>
  linkReferences("/checkout", "/new worktree").pipe(
    provideScopedLayer(ScriptedSpawner.make(() => ({ exit: 2, stderr: "missing root\nmore details" })).layer),
    Effect.map((lines) => expect(lines).toEqual(["warning: machine-tools refs provision exited with code 2."])),
    testPlatform
  )
);

it.effect(
  "worktree new calls reference linking after copying files and prints its links",
  Effect.fnUntraced(function* () {
    const f = yield* fixture();
    yield* f.fs.makeDirectory(f.path.join(f.owner, ".git"));
    yield* f.fs.writeFileString(f.path.join(f.owner, ".env"), "COPIED=yes\n");
    yield* writeExecutable(
      f.path.join(f.bin, "git"),
      `#!/bin/sh
case "$1 $2" in
  "worktree list") printf 'worktree %s\\0HEAD 0000000000000000000000000000000000000000\\0branch refs/heads/main\\0\\0' "$PWD" ;;
  "worktree add") mkdir -p "$5" ;;
  "fetch origin"|"submodule update"|"config --local") exit 0 ;;
  "rev-parse --verify") printf '0000000000000000000000000000000000000000\\n' ;;
  *) exit 91 ;;
esac
`
    );
    yield* writeExecutable(f.path.join(f.bin, "bun"), "#!/bin/sh\nexit 0\n");
    yield* writeExecutable(
      f.path.join(f.bin, "machine-tools"),
      `#!/bin/sh
[ "$#" = 4 ] && [ "$1 $2 $3" = "refs provision --checkout" ] && [ -f "$4/.env" ] || exit 1
mkdir -p "$4/.repos"
for name in effect effect-tsgo effect-workspace; do
  dest="$BEEP_REFERENCES_ROOT/$name"
  if [ "$name" = effect-workspace ]; then dest="$BEEP_REFERENCES_ROOT"; fi
  ln -s "$dest" "$4/.repos/$name"
  echo ".repos/$name -> $dest"
done
`
    );
    const cli = yield* f.path.fromFileUrl(new URL("../src/bin.ts", import.meta.url));
    const ambientPath = yield* Config.String("PATH");
    const runtime = yield* ChildProcess.make("bun", ["-p", "process.execPath"], {
      env: { PATH: ambientPath },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [resolveExitCode, resolveStdout, resolveStderr] = yield* Effect.all(
      [
        runtime.exitCode,
        runtime.stdout.pipe(Stream.decodeText(), Stream.mkString),
        runtime.stderr.pipe(Stream.decodeText(), Stream.mkString),
      ],
      { concurrency: "unbounded" }
    );
    expect(resolveExitCode, resolveStderr).toBe(0);
    const bun = Str.trim(resolveStdout);
    expect(bun).not.toBe("");
    const probe = yield* ChildProcess.make(bun, ["-p", "typeof Bun"], {
      env: { PATH: ambientPath },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [probeExitCode, probeStdout, probeStderr] = yield* Effect.all(
      [
        probe.exitCode,
        probe.stdout.pipe(Stream.decodeText(), Stream.mkString),
        probe.stderr.pipe(Stream.decodeText(), Stream.mkString),
      ],
      { concurrency: "unbounded" }
    );
    expect(probeExitCode, probeStderr).toBe(0);
    expect(Str.trim(probeStdout)).toBe("object");
    const handle = yield* ChildProcess.make(bun, [cli, "worktree", "new", "topic"], {
      cwd: f.owner,
      env: { HOME: f.home, PATH: `${f.bin}:${ambientPath}`, BEEP_REFERENCES_ROOT: f.root },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = yield* Effect.all(
      [
        handle.exitCode,
        handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
        handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
      ],
      { concurrency: "unbounded" }
    );
    expect(exitCode, stderr).toBe(0);
    const target = f.path.join(f.temp, "owner-worktrees/topic");
    const readFileString5 = yield* f.fs.readFileString(f.path.join(target, ".env"));
    expect(readFileString5).toBe("COPIED=yes\n");
    for (const name of ["effect", "effect-tsgo", "effect-workspace"]) {
      expect(stdout).toContain(`reference: .repos/${name} ->`);
      const readLink6 = yield* f.fs.readLink(f.path.join(target, ".repos", name));
      expect(readLink6).toBe(name === "effect-workspace" ? f.root : f.path.join(f.root, name));
    }
  }, testPlatform),
  30000
);
