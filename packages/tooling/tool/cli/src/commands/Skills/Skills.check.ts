/**
 * The one check over installed skills: lock, front matter, mirror and Codex rows.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { formatJsonValue } from "@beep/repo-cli-kit/cli/Json";
import { A, O, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import { decodeCodexSkillsConfig, renderCodexConfigWithSkills } from "./CodexSkillsConfig.ts";
import { readSkillsLockDocument, SKILLS_LOCK_PATH } from "./internal/LockFile.ts";
import { checkInstalledSkills } from "./internal/SkillFrontmatterCheck.ts";
import { readSkillTree } from "./internal/SkillTree.ts";
import { SkillFrontmatterError, SkillsCommandError, SkillsDriftError } from "./Skills.errors.ts";
import { LocalSkillLockEntry, SkillsLockDocument } from "./SkillsLock.schemas.ts";
import type * as Digest from "effect/crypto/Digest";
import type { SkillFrontmatterReport } from "./SkillFrontmatter.schemas.ts";
import type { SkillLockedTree, SkillsLockEntry } from "./SkillsLock.schemas.ts";

const CLAUDE_SKILLS_DIR = ".claude/skills";
const AGENTS_SKILLS_DIR = ".agents/skills";
const AGENTS_SKILLS_LINK = "../.claude/skills";
const CODEX_CONFIG_PATH = ".codex/config.toml";

type CheckedEntry = {
  readonly skill: string;
  readonly entry: SkillsLockEntry;
  readonly drift: ReadonlyArray<string>;
};

const requireInsideRepo = Effect.fn("Skills.requireInsideRepo")(function* (
  repoRoot: string,
  file: string
): Effect.fn.Return<string, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(repoRoot).pipe(SkillsCommandError.mapError("Cannot resolve the repository root."));
  const target = yield* fs
    .realPath(path.join(repoRoot, file))
    .pipe(SkillsCommandError.mapError(`${file} is missing or a dangling link.`, file));
  return Str.startsWith(`${root}${path.sep}`)(target)
    ? target
    : yield* SkillsCommandError.make({ message: `${file} resolves outside the repository.`, file });
});

const listInstalledSkills = Effect.fn("Skills.listInstalledSkills")(function* (
  repoRoot: string
): Effect.fn.Return<ReadonlyArray<string>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const skillsDir = path.join(repoRoot, CLAUDE_SKILLS_DIR);
  const entries = yield* fs
    .readDirectory(skillsDir)
    .pipe(SkillsCommandError.mapError(`Failed to read ${CLAUDE_SKILLS_DIR}.`, skillsDir));
  return yield* Effect.filter(A.sort(entries, Str.Order), (entry) =>
    fs
      .exists(path.join(skillsDir, entry, "SKILL.md"))
      .pipe(SkillsCommandError.mapError(`Failed to inspect ${CLAUDE_SKILLS_DIR}/${entry}.`, skillsDir, entry))
  );
});

const treeDrift = (skill: string, locked: SkillLockedTree, actual: SkillLockedTree): ReadonlyArray<string> => {
  const before = R.fromIterableWith(locked.files, (file) => [file.path, file]);
  const after = R.fromIterableWith(actual.files, (file) => [file.path, file]);
  const paths = A.dedupe(A.appendAll(R.keys(before), R.keys(after)));
  return A.flatMap(A.sort(paths, Str.Order), (path) => {
    const file = `${CLAUDE_SKILLS_DIR}/${skill}/${path}`;
    return O.match(O.all([R.get(before, path), R.get(after, path)]), {
      onNone: () => [R.has(after, path) ? `added ${file}` : `missing ${file}`],
      onSome: ([was, is]) => (was.sha256 === is.sha256 && was.mode === is.mode ? [] : [`changed ${file}`]),
    });
  });
};

const checkEntry = Effect.fn("Skills.checkEntry")(function* (
  repoRoot: string,
  skill: string,
  locked: O.Option<SkillsLockEntry>
): Effect.fn.Return<CheckedEntry, SkillsCommandError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const path = yield* Path.Path;
  if (O.isNone(locked)) {
    const drift = [`${SKILLS_LOCK_PATH} has no entry for ${CLAUDE_SKILLS_DIR}/${skill}`];
    return { skill, entry: LocalSkillLockEntry.make({}), drift };
  }
  const entry = locked.value;
  if (entry.tree === undefined) {
    return { skill, entry, drift: [] };
  }
  const tree = yield* readSkillTree(path.join(repoRoot, CLAUDE_SKILLS_DIR, skill), skill);
  return { skill, entry: { ...entry, tree }, drift: treeDrift(skill, entry.tree, tree) };
});

const checkLock = Effect.fn("Skills.checkLock")(function* (repoRoot: string, installed: ReadonlyArray<string>) {
  const { document, text } = yield* readSkillsLockDocument(repoRoot);
  const checked = yield* Effect.forEach(installed, (skill) =>
    checkEntry(repoRoot, skill, R.get(document.skills, skill))
  );
  const orphans = A.filter(R.keys(document.skills), (skill) => !A.contains(installed, skill));
  const drift = [
    ...A.flatMap(checked, (result) => result.drift),
    ...A.map(orphans, (skill) => `missing ${CLAUDE_SKILLS_DIR}/${skill}/SKILL.md, which ${SKILLS_LOCK_PATH} lists`),
  ];
  const skills = R.fromIterableWith(checked, ({ entry, skill }) => [skill, entry]);
  const rendered = formatJsonValue(SkillsLockDocument.make({ version: 3, skills }));
  return A.isReadonlyArrayEmpty(drift) && rendered !== text
    ? { rendered, drift: [`${SKILLS_LOCK_PATH} is not the text its skill files give`] }
    : { rendered, drift };
});

const mirrorIsCurrent = Effect.fn("Skills.mirrorIsCurrent")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const mirror = yield* Effect.option(fs.realPath(path.join(repoRoot, AGENTS_SKILLS_DIR)));
  const skills = yield* fs
    .realPath(path.join(repoRoot, CLAUDE_SKILLS_DIR))
    .pipe(SkillsCommandError.mapError(`Failed to resolve ${CLAUDE_SKILLS_DIR}.`));
  return O.contains(mirror, skills);
});

const writeMirror = Effect.fn("Skills.writeMirror")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const mirror = path.join(repoRoot, AGENTS_SKILLS_DIR);
  yield* fs
    .makeDirectory(path.dirname(mirror), { recursive: true })
    .pipe(
      Effect.andThen(requireInsideRepo(repoRoot, path.dirname(AGENTS_SKILLS_DIR))),
      Effect.andThen(fs.remove(mirror, { recursive: true, force: true })),
      Effect.andThen(fs.symlink(AGENTS_SKILLS_LINK, mirror)),
      SkillsCommandError.mapError(`Failed to link ${AGENTS_SKILLS_DIR} to ${CLAUDE_SKILLS_DIR}.`, mirror)
    );
});

const printFrontmatterReport = Effect.fn("Skills.printFrontmatterReport")(function* (report: SkillFrontmatterReport) {
  yield* Effect.forEach(report.advisories, ({ limit, lines, skill }) =>
    Console.log(
      `skills:check: advisory ${skill}/SKILL.md has ${lines} lines; the Agent Skills format recommends at most ${limit}. Move detail into references/.`
    )
  );
  if (A.isReadonlyArrayEmpty(report.issues)) {
    return;
  }
  yield* Console.log(`skills:check: frontmatter issues (${report.issues.length})`);
  yield* Effect.forEach(report.issues, ({ message, skill }) =>
    Console.log(`- ${CLAUDE_SKILLS_DIR}/${skill}/SKILL.md: ${message}`)
  );
  yield* Console.log(
    "Agent Skills frontmatter allows name, description, license, compatibility, metadata, and allowed-tools, plus Claude Code's native keys; put repo extras such as version and status under metadata."
  );
});

/**
 * Checks every installed skill, or renews the generated files with `write`.
 *
 * **Details**
 *
 * The lock must list exactly the installed skills, and every file of a locked
 * folder must match it. Front matter must follow the Agent Skills format,
 * `.agents/skills` must be `.claude/skills`, and `.codex/config.toml` must
 * enable every skill. `write` renews hashes, rows and the mirror link. It keeps
 * each recorded origin and license, adds an unlisted folder as `local`, and
 * writes nothing while a front matter issue is open.
 *
 * **Example** (Build the check)
 *
 * ```ts
 * import { checkSkills } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(checkSkills("/workspace/repo", false))) // true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param write - Renew the lock, the Codex rows and the mirror link instead of failing on them.
 * @returns Nothing when the skills are current; drift fails with one printed line per file.
 * @category use-cases
 * @since 0.0.0
 */
export const checkSkills = Effect.fn("Skills.checkSkills")(function* (
  repoRoot: string,
  write: boolean
): Effect.fn.Return<
  void,
  SkillsCommandError | SkillsDriftError | SkillFrontmatterError,
  FileSystem.FileSystem | Path.Path | Digest.Digest
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const configPath = yield* requireInsideRepo(repoRoot, CODEX_CONFIG_PATH);
  const lockPath = yield* requireInsideRepo(repoRoot, SKILLS_LOCK_PATH);
  const installed = yield* listInstalledSkills(repoRoot);
  const report = yield* checkInstalledSkills(path.join(repoRoot, CLAUDE_SKILLS_DIR), installed);
  yield* printFrontmatterReport(report);

  const lock = yield* checkLock(repoRoot, installed);
  const config = yield* fs
    .readFileString(configPath)
    .pipe(SkillsCommandError.mapError(`Failed to read ${CODEX_CONFIG_PATH}.`, configPath));
  const desiredConfig = renderCodexConfigWithSkills(config, installed);
  yield* decodeCodexSkillsConfig(desiredConfig).pipe(
    SkillsCommandError.mapError(`${CODEX_CONFIG_PATH} is invalid.`, configPath)
  );
  const mirrored = yield* mirrorIsCurrent(repoRoot);
  const drift = [
    ...lock.drift,
    ...(config === desiredConfig ? [] : [`${CODEX_CONFIG_PATH} does not enable exactly the installed skills`]),
    ...(mirrored ? [] : [`${AGENTS_SKILLS_DIR} is not a link to ${CLAUDE_SKILLS_DIR}`]),
  ];

  const renew = write && A.isReadonlyArrayEmpty(report.issues);
  if (A.isReadonlyArrayNonEmpty(drift)) {
    yield* Console.log(`skills:check: ${renew ? "renewed" : "drift"} (${drift.length})`);
    yield* Effect.forEach(drift, (line) => Console.log(`- ${line}`));
  }
  if (A.isReadonlyArrayNonEmpty(report.issues)) {
    return yield* SkillFrontmatterError.new(report.issues);
  }
  if (A.isReadonlyArrayEmpty(drift)) {
    return yield* Console.log(`skills:check: ${installed.length} skills are current`);
  }
  if (!renew) {
    return yield* SkillsDriftError.new(
      drift.length,
      "Skill files differ from their record. Undo the change, or accept it with `bun run beep skills check --write`."
    );
  }
  yield* fs
    .writeFileString(lockPath, lock.rendered)
    .pipe(SkillsCommandError.mapError(`Failed to write ${SKILLS_LOCK_PATH}.`, lockPath));
  yield* fs
    .writeFileString(configPath, desiredConfig)
    .pipe(SkillsCommandError.mapError(`Failed to write ${CODEX_CONFIG_PATH}.`, configPath));
  if (!mirrored) {
    yield* writeMirror(repoRoot);
  }
});
