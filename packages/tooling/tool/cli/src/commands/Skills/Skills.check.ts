/**
 * The one check over installed skills: lock, front matter, mirror and Codex rows.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { formatJsonValue } from "@beep/repo-cli-kit/cli/Json";
import { A, O, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { decodeCodexSkillsConfig, renderCodexConfigWithSkills } from "./CodexSkillsConfig.ts";
import { checkInstalledSkills } from "./internal/SkillFrontmatterCheck.ts";
import { readSkillsLockDocument, readSkillTree, SKILLS_LOCK_PATH } from "./internal/SkillTree.ts";
import { SkillFrontmatterError, SkillsCommandError, SkillsDriftError } from "./Skills.errors.ts";
import { LocalSkillLockEntry, LockedSkill, SkillsLockDocument, SkillsLockEntry } from "./SkillsLock.schemas.ts";
import type * as Digest from "effect/crypto/Digest";
import type { SkillLockedTree } from "./SkillsLock.schemas.ts";

const $I = $RepoCliId.create("commands/Skills/Skills.check");

const CLAUDE_SKILLS_DIR = ".claude/skills";
const AGENTS_SKILLS_DIR = ".agents/skills";
const AGENTS_SKILLS_LINK = "../.claude/skills";
const CODEX_CONFIG_PATH = ".codex/config.toml";

const isLockedSkill = S.is(LockedSkill);
const isVendoredSkill = S.is(LockedSkill.omit(["adhd"]));

class CheckedEntry extends S.Opaque<CheckedEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    skill: S.String,
    entry: SkillsLockEntry,
    drift: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("CheckedEntry", {
      description: "One installed skill: the entry its files give and how the recorded entry differs from it.",
    })
  )
) {}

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

const listSkills = Effect.fn("Skills.listSkills")(function* (
  repoRoot: string
): Effect.fn.Return<
  { readonly folders: ReadonlyArray<string>; readonly installed: ReadonlyArray<string> },
  SkillsCommandError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const skillsDir = path.join(repoRoot, CLAUDE_SKILLS_DIR);
  const inspectFailure = (entry: string) =>
    SkillsCommandError.mapError(`Failed to inspect ${CLAUDE_SKILLS_DIR}/${entry}.`, skillsDir, entry);
  const isFolder = Effect.fnUntraced(function* (entry: string) {
    const target = path.join(skillsDir, entry);
    const present = yield* fs.exists(target).pipe(inspectFailure(entry));
    if (!present) {
      return false;
    }
    const info = yield* fs.stat(target).pipe(inspectFailure(entry));
    return info.type === "Directory";
  });
  const entries = yield* fs
    .readDirectory(skillsDir)
    .pipe(SkillsCommandError.mapError(`Failed to read ${CLAUDE_SKILLS_DIR}.`, skillsDir));
  const names = A.sort(entries, Str.Order);
  const folders = yield* Effect.filter(names, isFolder, { concurrency: 1 });
  const installed = yield* Effect.filter(
    folders,
    (entry) => fs.exists(path.join(skillsDir, entry, "SKILL.md")).pipe(inspectFailure(entry)),
    { concurrency: 1 }
  );
  return { folders, installed };
});

const treeDrift = (skill: string, locked: SkillLockedTree, actual: SkillLockedTree): ReadonlyArray<string> => {
  const before = R.fromIterableWith(locked.files, (file) => [file.path, file]);
  const after = R.fromIterableWith(actual.files, (file) => [file.path, file]);
  const paths = A.sort(A.dedupe(A.appendAll(R.keys(before), R.keys(after))), Str.Order);
  return A.flatMap(paths, (path) => {
    const file = `${CLAUDE_SKILLS_DIR}/${skill}/${path}`;
    return O.match(O.all([R.get(before, path), R.get(after, path)]), {
      onNone: () => [R.has(after, path) ? `added ${file}` : `missing ${file}`],
      onSome: ([was, is]) => (was.sha256 === is.sha256 && was.mode === is.mode ? [] : [`changed ${file}`]),
    });
  });
};

const lockFault = (skill: string, entry: SkillsLockEntry): ReadonlyArray<string> => {
  if (isVendoredSkill(skill) && entry._tag !== "vendored") {
    return [`${SKILLS_LOCK_PATH} does not list ${skill} as vendored`];
  }
  return isLockedSkill(skill) && entry.tree === undefined
    ? [`${SKILLS_LOCK_PATH} does not lock the files of ${skill}`]
    : [];
};

const checkEntry = Effect.fn("Skills.checkEntry")(function* (
  repoRoot: string,
  skill: string,
  locked: O.Option<SkillsLockEntry>
): Effect.fn.Return<CheckedEntry, SkillsCommandError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const path = yield* Path.Path;
  if (O.isNone(locked)) {
    const drift = [`${SKILLS_LOCK_PATH} has no entry for ${CLAUDE_SKILLS_DIR}/${skill}`];
    return CheckedEntry.make({ skill, entry: LocalSkillLockEntry.make({}), drift });
  }
  const entry = locked.value;
  const fault = lockFault(skill, entry);
  if (entry.tree === undefined) {
    return CheckedEntry.make({ skill, entry, drift: fault });
  }
  const tree = yield* readSkillTree(path.join(repoRoot, CLAUDE_SKILLS_DIR, skill), skill);
  return CheckedEntry.make({
    skill,
    entry: { ...entry, tree },
    drift: [...fault, ...treeDrift(skill, entry.tree, tree)],
  });
});

const checkLock = Effect.fn("Skills.checkLock")(function* (
  repoRoot: string,
  folders: ReadonlyArray<string>,
  installed: ReadonlyArray<string>
) {
  const { document, text } = yield* readSkillsLockDocument(repoRoot);
  const checked = yield* Effect.forEach(
    installed,
    (skill) => checkEntry(repoRoot, skill, R.get(document.skills, skill)),
    { concurrency: 1 }
  );
  const isListed = (skill: string) => R.has(document.skills, skill);
  const orphans = A.filter(R.keys(document.skills), (skill) => !A.contains(installed, skill));
  const unlisted = A.filter(folders, (folder) => !isListed(folder));
  const unrecorded = A.filter(installed, (skill) =>
    O.match(R.get(document.skills, skill), {
      onNone: () => isLockedSkill(skill),
      onSome: (entry) => A.isReadonlyArrayNonEmpty(lockFault(skill, entry)),
    })
  );
  const dropped = A.filter(
    orphans,
    (skill) =>
      O.exists(R.get(document.skills, skill), (entry) => entry.tree !== undefined) &&
      (isLockedSkill(skill) || A.isReadonlyArrayNonEmpty(unlisted) || A.contains(folders, skill))
  );
  const absent = A.filter(LockedSkill.literals, (skill) => !A.contains(installed, skill) && !isListed(skill));
  const drift = [
    ...A.flatMap(checked, (result) => result.drift),
    ...A.map(
      absent,
      (skill) =>
        `missing ${CLAUDE_SKILLS_DIR}/${skill}/SKILL.md and its entry in ${SKILLS_LOCK_PATH}, which it must have`
    ),
    ...A.map(orphans, (skill) => `missing ${CLAUDE_SKILLS_DIR}/${skill}/SKILL.md, which ${SKILLS_LOCK_PATH} lists`),
  ];
  const skills = R.fromIterableWith(checked, ({ entry, skill }) => [skill, entry]);
  const rendered = formatJsonValue(SkillsLockDocument.make({ version: 3, skills }));
  const stale = A.isReadonlyArrayEmpty(drift) && rendered !== text;
  return {
    added: A.filter(installed, (skill) => !isListed(skill)),
    drift: stale ? [`${SKILLS_LOCK_PATH} is not the text its skill files give`] : drift,
    lost: [...unrecorded, ...dropped, ...absent],
    rendered,
    text,
    unlisted,
  };
});

type CheckedLock = Effect.Success<ReturnType<typeof checkLock>>;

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

const replaceFiles = Effect.fn("Skills.replaceFiles")(function* (
  files: ReadonlyArray<{
    readonly file: string;
    readonly target: string;
    readonly was: string;
    readonly text: string;
  }>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const drafts = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* ({ file, target, text }) {
      const directory = path.dirname(target);
      const folder = yield* fs
        .makeTempDirectoryScoped({ directory, prefix: ".skills-" })
        .pipe(SkillsCommandError.mapError(`Failed to write ${file}.`, target));
      const draft = path.join(folder, path.basename(target));
      yield* fs.writeFileString(draft, text).pipe(
        Effect.andThen(fs.stat(target)),
        Effect.flatMap(({ mode }) => fs.chmod(draft, mode & 0o777)),
        SkillsCommandError.mapError(`Failed to write ${file}.`, target)
      );
      return { file, target, draft };
    }),
    { concurrency: 1 }
  );
  yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* ({ file, target, was }) {
      const now = yield* fs.readFileString(target).pipe(SkillsCommandError.mapError(`Failed to read ${file}.`, target));
      if (now !== was) {
        return yield* SkillsCommandError.make({
          file: target,
          message: `${file} was edited while this command ran, so nothing was replaced. Run it again.`,
        });
      }
    }),
    { concurrency: 1, discard: true }
  );
  yield* Effect.forEach(
    drafts,
    ({ draft, file, target }) =>
      fs.rename(draft, target).pipe(SkillsCommandError.mapError(`Failed to replace ${file}.`, target)),
    { concurrency: 1, discard: true }
  );
}, Effect.scoped);

const printFrontmatterReport = Effect.fn("Skills.printFrontmatterReport")(function* (
  report: Effect.Success<ReturnType<typeof checkInstalledSkills>>
) {
  yield* Effect.forEach(
    report.advisories,
    ({ limit, lines, skill }) =>
      Console.log(
        `skills:check: advisory ${skill}/SKILL.md has ${lines} lines; the Agent Skills format recommends at most ${limit}. Move detail into references/.`
      ),
    { concurrency: 1, discard: true }
  );
  if (A.isReadonlyArrayEmpty(report.issues)) {
    return;
  }
  yield* Console.log(`skills:check: frontmatter issues (${report.issues.length})`);
  yield* Effect.forEach(
    report.issues,
    ({ message, skill }) => Console.log(`- ${CLAUDE_SKILLS_DIR}/${skill}/SKILL.md: ${message}`),
    { concurrency: 1, discard: true }
  );
  yield* Console.log(
    "Agent Skills frontmatter allows name, description, license, compatibility, metadata, and allowed-tools, plus Claude Code's native keys; put repo extras such as version and status under metadata."
  );
});

const printDrift = Effect.fn("Skills.printDrift")(function* (drift: ReadonlyArray<string>, renew: boolean) {
  if (A.isReadonlyArrayEmpty(drift)) {
    return;
  }
  yield* Console.log(`skills:check: ${renew ? "renewed" : "drift"} (${drift.length})`);
  yield* Effect.forEach(drift, (line) => Console.log(`- ${line}`), { concurrency: 1, discard: true });
});

const driftRefusal = (lock: CheckedLock, driftCount: number, write: boolean): O.Option<SkillsDriftError> => {
  if (A.isReadonlyArrayNonEmpty(lock.lost)) {
    const unlisted = A.isReadonlyArrayEmpty(lock.unlisted)
      ? ""
      : ` Folders without an entry: ${A.join(lock.unlisted, ", ")}.`;
    return O.some(
      SkillsDriftError.new(
        driftCount,
        `${SKILLS_LOCK_PATH} would lose its record of ${A.join(lock.lost, ", ")}, so \`--write\` refuses.${unlisted} Restore the entry from Git, move it by hand to the new name of a renamed folder, or remove a deleted skill from \`LockedSkill\`.`
      )
    );
  }
  return write
    ? O.none()
    : O.some(
        SkillsDriftError.new(
          driftCount,
          "Skill files differ from their record. Undo the change, or accept it with `bun run beep skills check --write`."
        )
      );
};

/**
 * Checks every installed skill, or renews the generated files with `write`.
 *
 * **Details**
 *
 * The lock must list exactly the installed skills, and every file of a locked
 * folder must match it. Front matter must follow the Agent Skills format,
 * `.agents/skills` must be `.claude/skills`, and `.codex/config.toml` must
 * enable every skill. Every {@link LockedSkill} must be installed and keep its
 * locked files, and its origin when it is vendored. `write` renews hashes, rows
 * and the mirror link. It keeps each recorded origin and license, and adds an
 * unlisted folder as `local`, which it prints. It writes nothing while a front
 * matter issue is open or while the lock would lose the record of a locked
 * skill: an entry with files goes only when its folder is gone, no unlisted
 * folder is there and {@link LockedSkill} no longer names it. A replaced file
 * keeps its permissions, and `write` replaces nothing when the lock or the Codex
 * settings changed while it ran.
 *
 * **Example** (Build the check)
 *
 * ```ts import.meta.vitest name="Build the check"
 * import { checkSkills } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(checkSkills("/workspace/repo", false)) // => true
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
  const { folders, installed } = yield* listSkills(repoRoot);
  const report = yield* checkInstalledSkills(path.join(repoRoot, CLAUDE_SKILLS_DIR), installed);
  yield* printFrontmatterReport(report);

  const lock = yield* checkLock(repoRoot, folders, installed);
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

  const refusal = driftRefusal(lock, drift.length, write);
  yield* printDrift(drift, A.isReadonlyArrayEmpty(report.issues) && O.isNone(refusal));
  if (A.isReadonlyArrayNonEmpty(report.issues)) {
    return yield* SkillFrontmatterError.new(report.issues);
  }
  if (A.isReadonlyArrayEmpty(drift)) {
    return yield* Console.log(`skills:check: ${installed.length} skills are current`);
  }
  if (O.isSome(refusal)) {
    return yield* refusal.value;
  }
  yield* replaceFiles([
    { file: SKILLS_LOCK_PATH, target: lockPath, was: lock.text, text: lock.rendered },
    { file: CODEX_CONFIG_PATH, target: configPath, was: config, text: desiredConfig },
  ]);
  if (!mirrored) {
    yield* writeMirror(repoRoot);
  }
  yield* Effect.forEach(
    lock.added,
    (skill) => Console.log(`- recorded as local, no origin: ${CLAUDE_SKILLS_DIR}/${skill}`),
    { concurrency: 1, discard: true }
  );
});
