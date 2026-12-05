import * as A from "effect/Array";
import { expect, test } from "bun:test";
import * as Str from "effect/String";
import { rt } from "./validate_artifacts.ts";
import scalars from "./scalar-fixtures.json";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import fixtures from "./parity-fixtures.json";

const script = new URL("validate_artifacts.ts", import.meta.url).pathname;
for (const fixture of fixtures) {
  test(`Python oracle: ${A.join(fixture.args, " ")}`, () => {
    const result = Bun.spawnSync([process.execPath, "--no-env-file", script, ...fixture.args], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(fixture.status);
    const dirty = " - .: the working tree has TRACKED modifications but the manifest asserts dirty: false\n";
    let stdout = result.stdout.toString();
    if ("normalization" in fixture && Str.includes(stdout, dirty))
      {
        stdout = Str.replace(stdout, dirty, "");
        const match = /VIOLATIONS \((\d+)\):/.exec(stdout);
        if (match !== null) stdout = Str.replace(stdout, match[0], `VIOLATIONS (${Number(match[1]) - 1}):`);
      }
    expect(new Bun.CryptoHasher("sha256").update(stdout).digest("hex")).toBe(fixture.stdoutSha256);
    expect(new Bun.CryptoHasher("sha256").update(result.stderr).digest("hex")).toBe(fixture.stderrSha256);
  }, 30000);
}
test("CLI usage and strict run-id rotation parser", () => Effect.runPromise(Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const run = (...args: string[]) =>
    Bun.spawnSync([process.execPath, script, ...args], { stdout: "pipe", stderr: "pipe" });
  expect(run().exitCode).toBe(2);
  expect(run("--print-run-id").stderr.toString()).toBe("usage: --print-run-id <ontology-root>\n");
  expect(run("missing", "--repo").stderr.toString()).toBe("usage: --repo requires a repository path\n");
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "validator-run-id-" });
  {
    yield* fs.makeDirectory(`${dir}/work`);
    yield* fs.writeFileString(`${dir}/work/run-manifest.yaml`, "run_id: !!str orun-2026-08-29T00:00:00Z\r\n");
    expect(run("--print-run-id", dir).stdout.toString()).toBe("orun-2026-08-29T00:00:00Z\n");
  }
}).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer))));
test("trusted TypeScript adapters execute inside the existing sandbox", () => Effect.runPromise(Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "ontology-adapter-" });
  const repo = yield* fs.makeTempDirectoryScoped({ prefix: "ontology-repo-" });
  yield* fs.chmod(dir, 0o700);
  const adapter = `${dir}/adapter-synthetic.ts`;
  yield* fs.writeFileString(
    adapter,
    'import * as fs from "node:fs";\nconst args=process.argv.slice(2);if(args[0]==="--self-check"){if(!fs.existsSync(args[1]+"/fixture.txt"))process.exit(1);console.log("SELF-CHECK PASS");}else{fs.writeFileSync(args[args.indexOf("--out")+1]+"/synthetic.yaml","id: synthetic\\n");console.log("OBSERVE PASS");}\n',
    { mode: 0o600 }
  );
  yield* fs.makeDirectory(`${repo}/golden`);
  yield* fs.writeFileString(`${repo}/golden/fixture.txt`, "synthetic");
  const runner = new URL("run_adapter_sandbox.sh", import.meta.url).pathname;
  {
    const self = Bun.spawnSync(["bash", runner, adapter, repo, "self-check", `${repo}/golden`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(self.exitCode).toBe(0);
    expect(self.stdout.toString()).toBe("SELF-CHECK PASS\n");
    const observe = Bun.spawnSync(["bash", runner, adapter, repo, "observe", `${repo}/output`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(observe.exitCode).toBe(0);
    expect(observe.stdout.toString()).toBe("OBSERVE PASS\n");
    const output = yield* fs.readFileString(`${repo}/output/synthetic.yaml`);
    expect(output).toBe("id: synthetic\n");
    const refused = Bun.spawnSync(["bash", runner, `${repo}/golden/fixture.txt`, repo, "observe", `${repo}/output`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(refused.exitCode).toBe(65);
  }
}).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer))));
test("Python Unicode ordering, path ordering and decimal parsing remain compatible", () => {
  expect(rt.invoke(rt.builtin("sorted"), ["😀", "\ue000"])).toEqual(["\ue000", "😀"]);
  expect(rt.invoke(rt.builtin("int"), "٠١")).toBe(1);
  expect(rt.invoke(rt.builtin("int"), "１_２")).toBe(12);
  expect(rt.invoke(rt.builtin("int"), 1.9)).toBe(1);
  expect(() => rt.invoke(rt.builtin("yload"), Buffer.from([0xff]))).toThrow();
  const paths = [rt.invoke(rt.builtin("Path"), "a.yaml"), rt.invoke(rt.builtin("Path"), "a/file")];
  const sorted = A.map(rt.iter(rt.invoke(rt.builtin("sorted"), paths)), (value) => rt.invoke(rt.builtin("str"), value));
  expect(sorted).toEqual(["a/file", "a.yaml"]);
});
test("recorded YAML scalar types preserve exact integer and float checks", () => {
  for (const fixture of scalars) {
    const value = rt.invoke(rt.builtin("yload"), fixture.source);
    expect(rt.attr(rt.invoke(rt.builtin("type"), value), "__name__")).toBe(fixture.type);
    expect(rt.invoke(rt.builtin("str"), value)).toBe(fixture.text);
  }
});
test("Python whitespace, escaped regex literals and recursive aliases stay bounded", () => {
  expect(rt.method("\x1c \x85", "strip")).toBe("");
  expect(rt.method("\ufeff", "strip")).toBe("\ufeff");
  expect(rt.method(rt.builtin("re"), "fullmatch", "\\s+", "\x1c\x85")).not.toBeNull();
  expect(rt.method(rt.builtin("re"), "fullmatch", "\\S+", "\ufeff")).not.toBeNull();
  const literal = rt.method(rt.builtin("re"), "escape", "foo\\Z");
  expect(rt.method(rt.builtin("re"), "search", literal, "foo\\Z")).not.toBeNull();
  const recursive = rt.invoke(rt.builtin("yload"), "&self [*self]");
  expect(rt.invoke(rt.builtin("str"), recursive)).toBe("[[...]]");
  expect(() => rt.invoke(rt.builtin("yload"), "base: &base {a: 1}\ncopy: {<<: *base}\n")).toThrow();
  expect(() => rt.invoke(rt.builtin("yload"), "!!unknown x")).toThrow();
  expect(() => rt.invoke(rt.builtin("yload"), "!!unknown [x]")).toThrow();
  expect(() => rt.invoke(rt.builtin("yload"), "anchor: &a {x: 1}\n? *a\n: 2\n")).toThrow();
});

test("filesystem operations preserve relative links, missing targets, and invalid parent errors", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "validator-link-" });
    const file = rt.invoke(rt.builtin("Path"), `${dir}/target`);
    const link = rt.invoke(rt.builtin("Path"), `${dir}/link`);
    const missingChild = rt.invoke(rt.builtin("Path"), `${dir}/target/child`);

    expect(rt.method(file, "write_text", "artifact")).toBe(8);
    rt.method(link, "symlink_to", "target");
    expect(rt.method(link, "is_symlink")).toBe(true);
    expect(rt.method(link, "is_file")).toBe(true);
    expect(rt.method(link, "read_text")).toBe("artifact");
    expect(rt.invoke(rt.builtin("str"), rt.method(link, "resolve"))).toBe(`${dir}/target`);
    expect(() => rt.method(missingChild, "is_file")).toThrow(/ENOTDIR/);

    yield* fs.remove(`${dir}/target`);
    expect(rt.method(link, "is_symlink")).toBe(true);
    expect(rt.method(link, "is_file")).toBe(false);
    expect(() => rt.method(link, "read_text")).toThrow(/ENOENT/);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer), Effect.runPromise)
);

test.skipIf(process.getuid?.() === 0)("an unreadable artifact reports EACCES through the CLI", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "validator-unreadable-" });
    yield* fs.makeDirectory(`${dir}/work`);
    yield* fs.writeFileString(`${dir}/work/run-manifest.yaml`, "run_id: orun-2026-08-29T00:00:00Z");
    yield* fs.chmod(`${dir}/work/run-manifest.yaml`, 0);

    const manifest = rt.invoke(rt.builtin("Path"), `${dir}/work/run-manifest.yaml`);
    expect(() => rt.method(manifest, "read_text")).toThrow(/EACCES/);

    const result = Bun.spawnSync([process.execPath, script, "--print-run-id", dir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe("");
    expect(result.stderr.toString()).toMatch(/^refusing: manifest unreadable \(\[Errno 13\] Permission denied:/);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer), Effect.runPromise)
);

test("the synchronous subprocess timeout still reaches the Python timeout boundary", () => {
  const run = rt.attr(rt.builtin("subprocess"), "run");
  expect(() =>
    rt.call(run, [[process.execPath, "-e", "setTimeout(() => {}, 1000)"]], { timeout: 0.05 })
  ).toThrow("command timed out");
});
