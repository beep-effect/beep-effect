import {
  checkSkills,
  decodeSkillsLockDocumentJson,
  LocalSkillLockEntry,
  LockedSkill,
  renderCodexConfigWithSkills,
  renewCodexConfig,
  SkillGitRevision,
  SkillLicense,
  SkillsLockDocument,
  skillsCommand,
  VendoredSkillLockEntry,
} from "@beep/repo-cli/commands/Skills";
import { checkInstalledSkills, cutFrontmatter } from "@beep/repo-cli/test/SharedInternals";
import { readSkillTree } from "@beep/repo-cli/test/Skills";
import { decodeJsoncText } from "@beep/repo-cli-kit/schema/TextCodec";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { A, O, Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { assert, describe, expect } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Toml from "effect/encoding/Toml";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { temporaryWorkingDirectory } from "./support/CommandTest.ts";

const runSkillsCommand = Command.runWith(skillsCommand, { version: "0.0.0" });
const CommandTestLayer = Layer.mergeAll(NodeServices.layer, TestConsole.layer, NodeCrypto.layer);
const encodeSkillsLockJson = S.encodeEffect(S.fromJsonString(SkillsLockDocument));

const LOCK = "skills-lock.json";
const CONFIG = ".codex/config.toml";

const skillText = (name: string): string => `---\nname: ${name}\ndescription: A test skill.\n---\n\n# ${name}\n`;

const temporaryRepository = Effect.gen(function* () {
  const root = yield* temporaryWorkingDirectory;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.join(root, ".git"), { recursive: true });
  return root;
}).pipe(Effect.withSpan("SkillsCommandTest.temporaryRepository"));

const writeProjectFile = Effect.fn("SkillsCommandTest.writeProjectFile")(function* (
  root: string,
  relativePath: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(root, relativePath);
  yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
  yield* fs.writeFileString(absolutePath, content);
});

const readProjectFile = Effect.fn("SkillsCommandTest.readProjectFile")(function* (root: string, relativePath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(path.join(root, relativePath));
});

const writeLock = Effect.fn("SkillsCommandTest.writeLock")(function* (
  root: string,
  skills: SkillsLockDocument["skills"]
) {
  const lock = yield* encodeSkillsLockJson(SkillsLockDocument.make({ version: 3, skills }));
  yield* writeProjectFile(root, LOCK, lock);
});

const readLock = Effect.fn("SkillsCommandTest.readLock")(function* (root: string) {
  const text = yield* readProjectFile(root, LOCK);
  return yield* decodeSkillsLockDocumentJson(text);
});

const vendoredEntry = (name: string, tree: VendoredSkillLockEntry["tree"]) =>
  VendoredSkillLockEntry.make({
    repository: "owner/repo",
    treePath: `skills/${name}`,
    commit: SkillGitRevision.make("91f21dfe1328585670275781b4525fff2507f917"),
    license: SkillLicense.make({ spdxId: "MIT", path: "LICENSE", sha256: tree.treeHash }),
    tree,
  });

const lockedEntries = Effect.fn("SkillsCommandTest.lockedEntries")(function* (root: string) {
  const entries = yield* Effect.forEach(
    LockedSkill.literals,
    Effect.fn("SkillsCommandTest.lockedEntry")(function* (name: LockedSkill) {
      yield* writeProjectFile(root, `.claude/skills/${name}/SKILL.md`, skillText(name));
      const tree = yield* readSkillTree(`${root}/.claude/skills/${name}`, name);
      const entry = name === "adhd" ? LocalSkillLockEntry.make({ tree }) : vendoredEntry(name, tree);
      return [name, entry] as const;
    }),
    { concurrency: 1 }
  );
  return R.fromEntries(entries);
});

const isLocked = S.is(LockedSkill);

const readOwnEntries = Effect.fn("SkillsCommandTest.readOwnEntries")(function* (root: string) {
  const { skills } = yield* readLock(root);
  return R.filter(skills, (_entry, name) => !isLocked(name));
});

const CURRENT = `skills:check: ${LockedSkill.literals.length + 2} skills are current`;

const currentRepository = Effect.gen(function* () {
  const root = yield* temporaryRepository;
  const path = yield* Path.Path;
  yield* writeProjectFile(root, ".claude/skills/alpha/SKILL.md", skillText("alpha"));
  yield* writeProjectFile(root, ".claude/skills/beta/SKILL.md", skillText("beta"));
  yield* writeProjectFile(root, ".claude/skills/beta/references/notes.md", "notes\n");
  yield* writeProjectFile(root, CONFIG, "[skills]\n  include_instructions = true\n");
  const tree = yield* readSkillTree(path.join(root, ".claude/skills/beta"), "beta");
  const beta = vendoredEntry("beta", tree);
  const locked = yield* lockedEntries(root);
  yield* writeLock(root, { ...locked, alpha: LocalSkillLockEntry.make({}), beta });
  yield* checkSkills(root, true);
  return root;
}).pipe(Effect.withSpan("SkillsCommandTest.currentRepository"));

const lockedRepository = Effect.gen(function* () {
  const root = yield* temporaryRepository;
  yield* writeProjectFile(root, CONFIG, "[skills]\n  include_instructions = true\n");
  const locked = yield* lockedEntries(root);
  yield* writeLock(root, locked);
  yield* checkSkills(root, true);
  return root;
}).pipe(Effect.withSpan("SkillsCommandTest.lockedRepository"));

const stoppingInTheMiddleOf = Effect.fn("SkillsCommandTest.stoppingInTheMiddleOf")(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  return FileSystem.FileSystem.of({
    ...fs,
    writeFileString: Effect.fn("FileSystem.writeFileString")(function* (
      ...[file, text, options]: Parameters<FileSystem.FileSystem["writeFileString"]>
    ) {
      if (!Str.endsWith(name)(file)) {
        return yield* fs.writeFileString(file, text, options);
      }
      yield* fs.writeFileString(file, Str.takeLeft(text, 9), options);
      return yield* PlatformError.systemError({
        _tag: "Unknown",
        module: "FileSystem",
        method: "writeFileString",
        description: "no space left",
      });
    }),
  });
});

const newLines = Effect.fn("SkillsCommandTest.newLines")(function* <Value, Failure, Needs>(
  action: Effect.Effect<Value, Failure, Needs>
) {
  const before = yield* TestConsole.logLines;
  const result = yield* action;
  const after = yield* TestConsole.logLines;
  return { result, printed: A.filter(A.drop(after, before.length), P.isString) };
});

const expectDrift = Effect.fn("SkillsCommandTest.expectDrift")(function* (root: string, lines: ReadonlyArray<string>) {
  const { printed, result: error } = yield* newLines(Effect.flip(checkSkills(root, false)));
  assert(error._tag === "SkillsDriftError");
  expect(error.driftCount).toBe(lines.length);
  expect(printed).toEqual([`skills:check: drift (${lines.length})`, ...A.map(lines, (line) => `- ${line}`)]);
});

const expectRefusedWrite = Effect.fn("SkillsCommandTest.expectRefusedWrite")(function* (root: string, skill: string) {
  const lock = yield* readProjectFile(root, LOCK);
  const config = yield* readProjectFile(root, CONFIG);
  const error = yield* Effect.flip(checkSkills(root, true));
  const lockAfter = yield* readProjectFile(root, LOCK);
  const configAfter = yield* readProjectFile(root, CONFIG);
  expect(error._tag).toBe("SkillsDriftError");
  expect(error.message).toContain(`would lose its record of ${skill}, so`);
  expect(lockAfter).toBe(lock);
  expect(configAfter).toBe(config);
  return error.message;
});

describe("skills command", () => {
  it("preserves unknown parent, row, and nested skill fields", () => {
    const native =
      '[skills]\ninclude_instructions = false\nfuture_key = "keep"\n[[skills.config]]\nname = "grill-me"\nenabled = false\nfuture_row = "keep-row"\n[skills.config.future]\nvalue = "keep-nested"\n[skills.future]\nvalue = "keep-table"\n[mcp_servers.native]\nurl = "keep-endpoint"\n';
    const rendered = renderCodexConfigWithSkills(native, ["grill-me", "closeout"]);
    expect(rendered).toContain('future_key = "keep"');
    expect(rendered).toContain('future_row = "keep-row"');
    expect(rendered).toContain('[skills.config.future]\nvalue = "keep-nested"');
    expect(rendered).toContain('[skills.future]\nvalue = "keep-table"');
    expect(rendered).toContain('[mcp_servers.native]\nurl = "keep-endpoint"');
    expect(rendered).toContain('name = "closeout"');
    expect(rendered).toContain('name = "grill-me"\nenabled = true');
  });

  it("retains an undiscovered skill row with native metadata", () => {
    const native =
      '[skills]\ninclude_instructions = true\n[[skills.config]]\nname = "unowned"\nenabled = false\nowner = "native"\n';
    expect(renderCodexConfigWithSkills(native, ["closeout"])).toContain(
      'name = "unowned"\nenabled = false\nowner = "native"'
    );
  });

  it("preserves native registrations after an unrelated table", () => {
    const native =
      '[skills]\ninclude_instructions = true\n[[skills.config]]\nname = "closeout"\nenabled = true\n[mcp_servers.native]\nurl = "native"\n[[skills.config]]\nname = "operator-skill"\nenabled = false\n[[skills.config]]\nname = "native-metadata"\nenabled = false\nowner = "operator"\n';
    const rendered = renderCodexConfigWithSkills(native, ["closeout"]);
    expect(Result.getOrThrow(Toml.parse(rendered))).toMatchObject({
      skills: {
        config: [
          { name: "closeout", enabled: true },
          { name: "operator-skill", enabled: false },
          { name: "native-metadata", enabled: false, owner: "operator" },
        ],
      },
    });
    expect(rendered).toContain('name = "operator-skill"\nenabled = false');
    expect(rendered).toContain('name = "native-metadata"\nenabled = false\nowner = "operator"');
  });

  it("does not duplicate a desired native row after another table", () => {
    const native =
      '[skills]\ninclude_instructions = true\n[mcp_servers.native]\nurl = "native"\n[[skills.config]]\nname = "closeout"\nenabled = false\nowner = "operator"\n';
    const rendered = renderCodexConfigWithSkills(native, ["closeout"]);
    expect(Result.getOrThrow(Toml.parse(rendered))).toMatchObject({
      skills: { config: [{ name: "closeout", enabled: true, owner: "operator" }] },
    });
    expect(O.getOrNull(Str.match(/name = "closeout"/g)(rendered))).toHaveLength(1);
    expect(renderCodexConfigWithSkills(rendered, ["closeout"])).toBe(rendered);
  });

  it("enables a listed row without an enabled field and keeps a row without a name", () => {
    const table = "include_instructions = true\n[[skills.config]]";
    const unnamed = "[[skills.config]]\nenabled = false";
    const rendered = renderCodexConfigWithSkills(`[skills]\n${table}\nname = "closeout"\n${unnamed}`, ["closeout"]);
    expect(rendered).toBe(`[skills]\n  ${table}\nname = "closeout"\n    enabled = true\n${unnamed}`);
  });

  it("finds the skills table and its rows when their headers hold spaces or a comment", () => {
    const native =
      '[ skills ] # owned by the check\ninclude_instructions = true\n[[ skills . config ]] # one row\nname = "closeout"\nenabled = false\n';
    const rendered = renderCodexConfigWithSkills(native, ["closeout"]);
    expect(Result.getOrThrow(Toml.parse(rendered))).toEqual({
      skills: { include_instructions: true, config: [{ name: "closeout", enabled: true }] },
    });
    expect(rendered).toContain("[ skills ] # owned by the check");
  });

  it("renders Codex skills while preserving later tables", () => {
    const rendered = renderCodexConfigWithSkills(
      A.join(
        [
          "[features]",
          "  apps = false",
          "",
          "[skills]",
          "  include_instructions = true",
          "  [[skills.config]]",
          '    name = "stale"',
          "    enabled = true",
          "",
          "[mcp_servers.webstorm]",
          '  url = "http://127.0.0.1:64542/stream"',
          "",
        ],
        "\n"
      ),
      ["grill-me", "local-only"]
    );

    expect(rendered).toContain('name = "grill-me"');
    expect(rendered).toContain('name = "local-only"');
    expect(rendered).not.toContain('name = "stale"');
    expect(rendered).toContain("[mcp_servers.webstorm]");
  });
});

it.layer(CommandTestLayer, { timeout: "30 seconds" })("skills check", (it) => {
  it.effect("accepts a repository its own write brought up to date", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const { printed } = yield* newLines(checkSkills(root, false));
      expect(printed).toEqual([CURRENT]);
    })
  );

  it.effect("names a changed, an added and a missing file of a locked skill", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* writeProjectFile(root, ".claude/skills/beta/SKILL.md", `${skillText("beta")}x`);
      yield* writeProjectFile(root, ".claude/skills/beta/extra.md", "extra\n");
      yield* fs.remove(`${root}/.claude/skills/beta/references/notes.md`);
      yield* expectDrift(root, [
        "changed .claude/skills/beta/SKILL.md",
        "added .claude/skills/beta/extra.md",
        "missing .claude/skills/beta/references/notes.md",
      ]);
    })
  );

  it.effect("sees a change made through the .agents mirror", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      yield* writeProjectFile(root, ".agents/skills/beta/references/notes.md", "other\n");
      yield* expectDrift(root, ["changed .claude/skills/beta/references/notes.md"]);
    })
  );

  it.effect("names a file whose mode changed and a file replaced by a link to the same text", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      const notes = `${root}/.claude/skills/beta/references/notes.md`;
      yield* fs.chmod(`${root}/.claude/skills/beta/SKILL.md`, 0o755);
      yield* fs.remove(notes);
      yield* writeProjectFile(root, "notes.md", "notes\n");
      yield* fs.symlink(`${root}/notes.md`, notes);
      yield* expectDrift(root, [
        "changed .claude/skills/beta/SKILL.md",
        "changed .claude/skills/beta/references/notes.md",
      ]);
    })
  );

  it.effect("names an installed skill without an entry and an entry without a skill", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.rename(`${root}/.claude/skills/alpha`, `${root}/.claude/skills/gamma`);
      yield* writeProjectFile(root, ".claude/skills/gamma/SKILL.md", skillText("gamma"));
      yield* expectDrift(root, [
        "skills-lock.json has no entry for .claude/skills/gamma",
        "missing .claude/skills/alpha/SKILL.md, which skills-lock.json lists",
        ".codex/config.toml does not enable exactly the installed skills",
      ]);
    })
  );

  it.effect("fails and refuses to write once a locked skill has lost its tree", () =>
    Effect.gen(function* () {
      const root = yield* lockedRepository;
      const { skills } = yield* readLock(root);
      yield* writeLock(root, { ...skills, adhd: LocalSkillLockEntry.make({}) });
      yield* writeProjectFile(root, ".claude/skills/adhd/SKILL.md", `${skillText("adhd")}x`);
      yield* expectDrift(root, ["skills-lock.json does not lock the files of adhd"]);
      yield* expectRefusedWrite(root, "adhd");
    })
  );

  for (const locked of [true, false]) {
    it.effect(
      `fails and refuses to write once a vendored skill is listed as local ${locked ? "with" : "without"} a tree`,
      () =>
        Effect.gen(function* () {
          const root = yield* lockedRepository;
          const { skills } = yield* readLock(root);
          const tree = skills.teach?.tree;
          assert(tree !== undefined);
          yield* writeLock(root, { ...skills, teach: LocalSkillLockEntry.make(locked ? { tree } : {}) });
          yield* writeProjectFile(root, ".claude/skills/teach/SKILL.md", `${skillText("teach")}x`);
          yield* expectDrift(root, [
            "skills-lock.json does not list teach as vendored",
            ...(locked ? ["changed .claude/skills/teach/SKILL.md"] : []),
          ]);
          yield* expectRefusedWrite(root, "teach");
        })
    );
  }

  it.effect("refuses to write while the entry of a locked skill is missing", () =>
    Effect.gen(function* () {
      const root = yield* lockedRepository;
      const { skills } = yield* readLock(root);
      yield* writeLock(root, R.remove(skills, "teach"));
      yield* expectDrift(root, ["skills-lock.json has no entry for .claude/skills/teach"]);
      yield* expectRefusedWrite(root, "teach");
    })
  );

  it.effect("keeps the origin of a renamed vendored folder until its entry is moved by hand", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      const { skills } = yield* readLock(root);
      const beta = skills.beta;
      assert(beta !== undefined);
      yield* fs.rename(`${root}/.claude/skills/beta`, `${root}/.claude/skills/beta2`);
      yield* writeProjectFile(root, ".claude/skills/beta2/SKILL.md", skillText("beta2"));
      yield* expectRefusedWrite(root, "beta");

      yield* writeLock(root, { ...R.remove(skills, "beta"), beta2: beta });
      yield* checkSkills(root, true);
      const tree = yield* readSkillTree(`${root}/.claude/skills/beta2`, "beta2");
      const after = yield* readOwnEntries(root);
      expect(after).toEqual({ alpha: { _tag: "local" }, beta2: { ...beta, tree } });
    })
  );

  it.effect("drops the entry of a deleted vendored skill, but not while its folder is still there", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.remove(`${root}/.claude/skills/beta/SKILL.md`);
      yield* expectRefusedWrite(root, "beta");
      yield* fs.remove(`${root}/.claude/skills/beta`, { recursive: true });
      yield* checkSkills(root, true);
      const after = yield* readOwnEntries(root);
      expect(after).toEqual({ alpha: { _tag: "local" } });
    })
  );

  it.effect("keeps the entry of a deleted skill that LockedSkill still names", () =>
    Effect.gen(function* () {
      const root = yield* lockedRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.remove(`${root}/.claude/skills/teach`, { recursive: true });
      const message = yield* expectRefusedWrite(root, "teach");
      expect(message).toContain("remove a deleted skill from `LockedSkill`");
      expect(message).not.toContain("Folders without an entry");
    })
  );

  it.effect("refuses to write once a locked skill has lost both its folder and its entry", () =>
    Effect.gen(function* () {
      const root = yield* lockedRepository;
      const fs = yield* FileSystem.FileSystem;
      const { skills } = yield* readLock(root);
      yield* fs.remove(`${root}/.claude/skills/teach`, { recursive: true });
      yield* writeLock(root, R.remove(skills, "teach"));
      yield* expectDrift(root, [
        "missing .claude/skills/teach/SKILL.md and its entry in skills-lock.json, which it must have",
        ".codex/config.toml does not enable exactly the installed skills",
      ]);
      yield* expectRefusedWrite(root, "teach");
    })
  );

  it.effect("names an empty folder that keeps the entry of a deleted vendored skill", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.remove(`${root}/.claude/skills/beta`, { recursive: true });
      yield* fs.makeDirectory(`${root}/.claude/skills/leftover`);
      const message = yield* expectRefusedWrite(root, "beta");
      expect(message).toContain("Folders without an entry: leftover.");
    })
  );

  it.effect("skips a stray file and a dangling link beside the skill folders", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* writeProjectFile(root, ".claude/skills/notes.txt", "stray\n");
      yield* fs.symlink(`${root}/absent`, `${root}/.claude/skills/dangling`);
      const { printed } = yield* newLines(checkSkills(root, false));
      expect(printed).toEqual([CURRENT]);
    })
  );

  it.effect("names a repository and a skill that it cannot read", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      const noRepository = yield* Effect.flip(checkSkills(`${root}/absent`, false));
      expect(noRepository.message).toContain("Cannot resolve the repository root.");
      yield* fs.remove(`${root}/.claude/skills/alpha/SKILL.md`);
      yield* fs.makeDirectory(`${root}/.claude/skills/alpha/SKILL.md`);
      const unreadable = yield* Effect.flip(checkSkills(root, false));
      expect(unreadable).toMatchObject({ _tag: "SkillsCommandError", skill: "alpha" });
    })
  );

  it.effect("refuses a lock whose folder hash was edited while its files still match", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const text = yield* readProjectFile(root, LOCK);
      const edited = Str.replace(/"treeHash": "[0-9a-f]{64}"/, `"treeHash": "${Str.repeat(64)("0")}"`)(text);
      expect(edited).not.toBe(text);
      yield* writeProjectFile(root, LOCK, edited);
      yield* expectDrift(root, ["skills-lock.json is not the text its skill files give"]);
    })
  );

  it.effect("refuses a disabled Codex row and a mirror that is a real directory", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      const config = yield* readProjectFile(root, CONFIG);
      yield* writeProjectFile(root, CONFIG, Str.replace("enabled = true", "enabled = false")(config));
      yield* fs.remove(`${root}/.agents/skills`);
      yield* writeProjectFile(root, ".agents/skills/beta/SKILL.md", skillText("beta"));
      yield* expectDrift(root, [
        ".codex/config.toml does not enable exactly the installed skills",
        ".agents/skills is not a link to .claude/skills",
      ]);
    })
  );

  it.effect("renews hashes, rows and the mirror on write and keeps the recorded origin and license", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      const before = yield* readLock(root);
      yield* writeProjectFile(root, ".claude/skills/beta/SKILL.md", `${skillText("beta")}more\n`);
      yield* writeProjectFile(root, ".claude/skills/gamma/SKILL.md", skillText("gamma"));
      yield* fs.remove(`${root}/.claude/skills/alpha`, { recursive: true });
      yield* fs.remove(`${root}/.agents`, { recursive: true });

      const { printed } = yield* newLines(checkSkills(root, true));
      yield* checkSkills(root, false);

      expect(A.filter(printed, Str.includes("recorded as local"))).toEqual([
        "- recorded as local, no origin: .claude/skills/gamma",
      ]);
      const after = yield* readOwnEntries(root);
      const tree = yield* readSkillTree(`${root}/.claude/skills/beta`, "beta");
      expect(after).toEqual({
        beta: { ...before.skills.beta, tree },
        gamma: { _tag: "local" },
      });
      expect(tree.treeHash).not.toBe(before.skills.beta?.tree?.treeHash);
      const mirror = yield* fs.readLink(`${root}/.agents/skills`);
      expect(mirror).toBe("../.claude/skills");
      const config = yield* readProjectFile(root, CONFIG);
      expect(config).toContain('name = "gamma"');
      expect(config).not.toContain('name = "alpha"');
    })
  );

  it.effect.each([
    { file: LOCK, name: "skills-lock.json" },
    { file: CONFIG, name: "config.toml" },
  ])("changes no file when the write of $file stops half-way", ({ file, name }) =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* writeProjectFile(root, ".claude/skills/gamma/SKILL.md", skillText("gamma"));
      const folders = [root, `${root}/.codex`];
      const names = yield* Effect.forEach(folders, (folder) => fs.readDirectory(folder), { concurrency: 1 });
      const lock = yield* readProjectFile(root, LOCK);
      const config = yield* readProjectFile(root, CONFIG);
      const failing = yield* stoppingInTheMiddleOf(name);

      const error = yield* checkSkills(root, true).pipe(
        Effect.provideService(FileSystem.FileSystem, failing),
        Effect.flip
      );

      expect(error.message).toContain(`Failed to write ${file}.`);
      expect(error.message).toContain("no space left");
      const lockAfter = yield* readProjectFile(root, LOCK);
      const configAfter = yield* readProjectFile(root, CONFIG);
      const namesAfter = yield* Effect.forEach(folders, (folder) => fs.readDirectory(folder), { concurrency: 1 });
      expect(lockAfter).toBe(lock);
      expect(configAfter).toBe(config);
      expect(namesAfter).toEqual(names);
    })
  );

  it.effect.each([{ file: LOCK }, { file: CONFIG }])("replaces nothing when $file is saved meanwhile", ({ file }) =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* writeProjectFile(root, ".claude/skills/gamma/SKILL.md", skillText("gamma"));
      const before = yield* Effect.forEach([LOCK, CONFIG], (name) => readProjectFile(root, name), { concurrency: 1 });
      const original = yield* readProjectFile(root, file);
      const saved = `${original}\n`;
      const savedMeanwhile = FileSystem.FileSystem.of({
        ...fs,
        makeTempDirectoryScoped: Effect.fnUntraced(function* (options) {
          yield* fs.writeFileString(`${root}/${file}`, saved);
          return yield* fs.makeTempDirectoryScoped(options);
        }),
      });

      const error = yield* checkSkills(root, true).pipe(
        Effect.provideService(FileSystem.FileSystem, savedMeanwhile),
        Effect.flip
      );

      expect(error.message).toContain(`${file} was edited while this command ran`);
      const after = yield* Effect.forEach([LOCK, CONFIG], (name) => readProjectFile(root, name), { concurrency: 1 });
      expect(after).toEqual(A.map(before, (text, index) => ([LOCK, CONFIG][index] === file ? saved : text)));
    })
  );

  it.effect("keeps the permissions of the files it replaces", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const fs = yield* FileSystem.FileSystem;
      yield* writeProjectFile(root, ".claude/skills/gamma/SKILL.md", skillText("gamma"));
      yield* fs.chmod(`${root}/${CONFIG}`, 0o600);
      yield* fs.chmod(`${root}/${LOCK}`, 0o640);

      yield* checkSkills(root, true);

      const config = yield* fs.stat(`${root}/${CONFIG}`);
      const lock = yield* fs.stat(`${root}/${LOCK}`);
      expect(config.mode & 0o777).toBe(0o600);
      expect(lock.mode & 0o777).toBe(0o640);
    })
  );

  it.effect("names every front matter issue, advises on a long file and writes nothing", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      yield* writeProjectFile(
        root,
        ".claude/skills/local-only/SKILL.md",
        "---\nname: local-only\ndescription: Local test skill.\nversion: 0.1.0\n---\n\n# Local\n"
      );
      yield* writeProjectFile(root, ".claude/skills/misnamed/SKILL.md", skillText("other-name"));
      yield* writeProjectFile(
        root,
        ".claude/skills/json-fenced/SKILL.md",
        '---json\n{"name":"json-fenced","description":"JSON-fenced test skill."}\n---\n\n# JSON\n'
      );
      yield* writeProjectFile(
        root,
        ".claude/skills/long-one/SKILL.md",
        `---\nname: long-one\ndescription: Long test skill.\n---\n${Str.repeat(600)("line\n")}`
      );
      const lock = yield* readProjectFile(root, LOCK);
      const config = yield* readProjectFile(root, CONFIG);

      const { printed, result: error } = yield* newLines(Effect.flip(checkSkills(root, true)));
      assert(error._tag === "SkillFrontmatterError");
      expect(A.map(error.issues, (issue) => issue.skill)).toEqual(["json-fenced", "local-only", "misnamed"]);
      expect(printed).toContain("skills:check: frontmatter issues (3)");
      expect(printed).toContain("- .claude/skills/json-fenced/SKILL.md: SKILL.md has no YAML frontmatter block.");
      const names = (skill: string, text: string) =>
        A.some(
          printed,
          (line) => Str.startsWith(`- .claude/skills/${skill}/SKILL.md:`)(line) && Str.includes(text)(line)
        );
      expect(names("local-only", "version")).toBe(true);
      expect(names("misnamed", "other-name")).toBe(true);
      expect(A.some(printed, Str.includes("advisory long-one/SKILL.md has 604 lines"))).toBe(true);
      const lockAfter = yield* readProjectFile(root, LOCK);
      const configAfter = yield* readProjectFile(root, CONFIG);
      expect(lockAfter).toBe(lock);
      expect(configAfter).toBe(config);
    })
  );

  for (const [title, text] of [
    ["an older version", '{ "version": 2, "skills": {} }'],
    ["an unknown key", '{ "version": 3, "skills": { "alpha": { "_tag": "local", "ref": "main" } } }'],
    ["a vendored entry without its commit", '{ "version": 3, "skills": { "beta": { "_tag": "vendored" } } }'],
    ["broken JSON", "{"],
  ] as const) {
    it.effect(`fails closed on a lock with ${title}, on write too`, () =>
      Effect.gen(function* () {
        const root = yield* currentRepository;
        yield* writeProjectFile(root, LOCK, text);
        for (const write of [false, true]) {
          const error = yield* Effect.flip(checkSkills(root, write));
          expect(error._tag).toBe("SkillsCommandError");
          expect(error.message).toContain("skills-lock.json is not a valid version 3 skills lock.");
        }
        const after = yield* readProjectFile(root, LOCK);
        expect(after).toBe(text);
      })
    );
  }

  for (const file of [LOCK, CONFIG]) {
    it.effect(`refuses a missing ${file} and links that dangle or leave the repository`, () =>
      Effect.gen(function* () {
        const root = yield* currentRepository;
        const fs = yield* FileSystem.FileSystem;
        const outside = yield* fs.makeTempDirectoryScoped();
        yield* fs.copyFile(`${root}/${file}`, `${outside}/file`);
        const original = yield* fs.readFileString(`${outside}/file`);
        yield* fs.remove(`${root}/${file}`);
        const missing = yield* Effect.flip(checkSkills(root, true));
        expect(missing.message).toContain(`${file} is missing or a dangling link.`);
        yield* fs.symlink(`${root}/absent`, `${root}/${file}`);
        const dangling = yield* Effect.flip(checkSkills(root, true));
        expect(dangling.message).toContain(`${file} is missing or a dangling link.`);
        yield* fs.remove(`${root}/${file}`);
        yield* fs.symlink(`${outside}/file`, `${root}/${file}`);
        const escaping = yield* Effect.flip(checkSkills(root, true));
        expect(escaping.message).toBe(`${file} resolves outside the repository.`);
        const after = yield* fs.readFileString(`${outside}/file`);
        expect(after).toBe(original);
      })
    );
  }

  it.effect("adds the skills table to a Codex config without one and keeps the rest", () =>
    Effect.gen(function* () {
      const renewed = yield* renewCodexConfig('model = "native"\n', ["closeout"]);
      expect(Result.getOrThrow(Toml.parse(renewed))).toEqual({
        model: "native",
        skills: { include_instructions: true, config: [{ name: "closeout", enabled: true }] },
      });
    })
  );

  it.effect("refuses to write when a multi-line string holds a line that reads like a setting", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const config =
        "[skills]\ninclude_instructions = true\n[[skills.config]]\nname = 'alpha'\nnotes = '''\nenabled = false\n'''\n";
      yield* writeProjectFile(root, CONFIG, config);
      const error = yield* Effect.flip(checkSkills(root, true));
      expect(error.message).toContain("would change a setting that is not a skill row, so nothing was written");
      const after = yield* readProjectFile(root, CONFIG);
      expect(after).toBe(config);
    })
  );

  it.effect("refuses a Codex config that is not TOML and leaves it alone", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      yield* writeProjectFile(root, CONFIG, "[skills\nbroken");
      const error = yield* Effect.flip(checkSkills(root, true));
      expect(error.message).toContain(".codex/config.toml is invalid.");
      const after = yield* readProjectFile(root, CONFIG);
      expect(after).toBe("[skills\nbroken");
    })
  );

  it.effect("runs from the command line, lists its commands and reports a failure as an exit", () =>
    Effect.gen(function* () {
      const root = yield* currentRepository;
      const group = yield* newLines(runSkillsCommand([]));
      expect(group.printed).toEqual([
        "Skills commands:\n- bun run beep skills check\n- bun run beep skills check --write",
      ]);
      const current = yield* newLines(runSkillsCommand(["check"]));
      expect(current.printed).toEqual([CURRENT]);

      yield* writeProjectFile(root, ".claude/skills/beta/SKILL.md", `${skillText("beta")}x`);
      const errorsBefore = yield* TestConsole.errorLines;
      const exit = yield* Effect.exit(runSkillsCommand(["check"]));
      const errorsAfter = yield* TestConsole.errorLines;
      expect(exit._tag).toBe("Failure");
      const reported = A.filter(A.drop(errorsAfter, errorsBefore.length), P.isString);
      expect(A.filter(reported, Str.startsWith("skills:check: Skill files differ"))).toHaveLength(1);

      yield* runSkillsCommand(["check", "--write"]);
      yield* runSkillsCommand(["check"]);
    })
  );
});

const BiomeFileIncludes = S.Struct({ files: S.Struct({ includes: S.Array(S.String) }) });

const excludedByBiome = (includes: ReadonlyArray<string>) => (target: string) => {
  const segments = Str.split("/")(target);
  return A.some(A.range(1, segments.length), (depth) =>
    A.contains(includes, `!${A.join(A.take(segments, depth), "/")}`)
  );
};

it.layer(NodeServices.layer, { timeout: "30 seconds" })("vendored skill trees in this repository", (it) => {
  it.effect("keeps every vendored skill folder out of biome so formatting never changes its locked files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readFileString23 = yield* fs.readFileString(path.join(repoRoot, "skills-lock.json"));
      const lock = yield* decodeSkillsLockDocumentJson(readFileString23);
      const decodeBiome = decodeJsoncText(BiomeFileIncludes);
      const readFileString7 = yield* fs.readFileString(path.join(repoRoot, "biome.jsonc"));
      const biome = yield* decodeBiome(readFileString7);
      const vendoredTargets = A.flatMap(R.toEntries(lock.skills), ([name, entry]) =>
        entry._tag === "vendored" ? [`.claude/skills/${name}`, `.agents/skills/${name}`] : A.empty<string>()
      );

      expect(A.isArrayNonEmpty(vendoredTargets)).toBe(true);
      expect(A.filter(vendoredTargets, (target) => !excludedByBiome(biome.files.includes)(target))).toEqual([]);
    })
  );

  it.effect("keeps every vendored skill folder out of oxlint, whose fixes would change its locked files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const { skills } = yield* readLock(repoRoot);
      const config = yield* fs.readFileString(path.join(repoRoot, "oxlint.config.ts"));
      const vendored = R.keys(R.filter(skills, (entry) => entry._tag === "vendored"));
      const ignored = (name: string) => Str.includes(`".claude/skills/${name}/**"`)(config);

      expect(A.isArrayNonEmpty(vendored)).toBe(true);
      expect(A.filter(vendored, (name) => !ignored(name))).toEqual([]);
    })
  );

  it.effect("names exactly the skills whose files the lock holds, all vendored but adhd", () =>
    Effect.gen(function* () {
      const repoRoot = yield* findRepoRoot();
      const { skills } = yield* readLock(repoRoot);
      const locked = R.filter(skills, (entry) => entry.tree !== undefined);
      const vendored = R.filter(skills, (entry) => entry._tag === "vendored");
      expect(A.sort(R.keys(locked), Str.Order)).toEqual(LockedSkill.literals);
      expect(A.sort(R.keys(vendored), Str.Order)).toEqual(LockedSkill.omit(["adhd"]).literals);
    })
  );
});

it.layer(NodeServices.layer, { timeout: "30 seconds" })("installed skill frontmatter check", (it) => {
  it.effect("reads the YAML block through Effect and names engine diagnostics", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-skill-frontmatter-" });
      const skills: ReadonlyArray<readonly [string, string]> = [
        ["valid", "---\nname: valid\ndescription: A valid skill.\n---\n\n# Valid\n"],
        ["broken", "---\nname: [broken\n---\n\n# Broken\n"],
        ["doubled", "---\nname: doubled\ndescription: Doubled.\nname: doubled\n---\n"],
        ["toml", '+++\nname = "toml"\n+++\n'],
        ["unclosed", "---\nname: unclosed\ndescription: Unclosed.\n"],
      ];
      for (const [name, content] of skills) {
        yield* fs.makeDirectory(path.join(root, name), { recursive: true });
        yield* fs.writeFileString(path.join(root, name, "SKILL.md"), content);
      }
      const report = yield* checkInstalledSkills(
        root,
        A.map(skills, ([name]) => name)
      );
      expect(A.map(report.issues, (issue) => [issue.skill, issue.message])).toEqual([
        ["broken", "Invalid YAML frontmatter (Expected ',' at flow offset 8)."],
        ["doubled", "Invalid YAML frontmatter (Duplicate key 'name' at line 3)."],
        ["toml", "SKILL.md has no YAML frontmatter block."],
        ["unclosed", "SKILL.md has no YAML frontmatter block."],
      ]);
    })
  );
});

it("cuts only a leading, closed YAML block and preserves its line endings", () => {
  expect(cutFrontmatter("--- \t\r\na: |\r\n  b\r\n---\t \r\nbody")).toEqual(O.some("a: |\r\n  b\r\n"));
  expect(cutFrontmatter("---\n---")).toEqual(O.some(""));
  for (const text of ["\uFEFF---\n---", " ---\n---", "---\n ---", "---\na: b", "+++\n+++", "---json\n---"]) {
    expect(cutFrontmatter(text)).toEqual(O.none());
  }
});
