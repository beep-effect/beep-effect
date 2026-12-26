/**
 * Reading `skills-lock.json`, and hashing an installed skill folder the way Git records it.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { concatBytes } from "@beep/repo-cli-kit/cli/Bytes";
import { Sha256HexFromBytes } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { SkillsCommandError } from "../Skills.errors.ts";
import { decodeSkillsLockDocumentJson, SkillLockedFile, SkillLockedTree } from "../SkillsLock.schemas.ts";
import type { Sha256Hex } from "@beep/schema";
import type * as Digest from "effect/crypto/Digest";
import type { SkillsLockDocument } from "../SkillsLock.schemas.ts";

const $I = $RepoCliId.create("commands/Skills/internal/SkillTree");

class SkillFile extends S.Opaque<SkillFile, { readonly brand: unique symbol }>()(
  S.Struct({
    path: SkillLockedFile.fields.path,
    mode: SkillLockedFile.fields.mode,
    bytes: S.Uint8Array,
  }).pipe(
    $I.annoteSchema("SkillFile", {
      description: "One file of an installed skill folder, before it is hashed.",
    })
  )
) {}

const textEncoder = new TextEncoder();
const decodeSha256HexFromBytes = S.decodeUnknownEffect(Sha256HexFromBytes);

const hashBytes = Effect.fn("SkillTree.hashBytes")(function* (
  bytes: Uint8Array,
  label: string
): Effect.fn.Return<Sha256Hex, SkillsCommandError, Digest.Digest> {
  return yield* decodeSha256HexFromBytes(bytes).pipe(
    SkillsCommandError.mapError(`Failed to compute the SHA-256 digest of ${label}.`, label)
  );
});

const readSkillFiles = Effect.fn("SkillTree.readSkillFiles")(function* (
  skillDir: string,
  skill: string
): Effect.fn.Return<ReadonlyArray<SkillFile>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const readEntry = Effect.fn("SkillTree.readEntry")(function* (
    file: string
  ): Effect.fn.Return<ReadonlyArray<SkillFile>, SkillsCommandError> {
    const relative = path.relative(skillDir, file);
    const link = yield* Effect.option(fs.readLink(file));
    if (O.isSome(link)) {
      return [SkillFile.make({ path: relative, mode: "120000", bytes: textEncoder.encode(link.value) })];
    }
    const stat = yield* fs.stat(file).pipe(SkillsCommandError.mapError(`Failed to inspect ${file}.`, file, skill));
    if (stat.type === "Directory") {
      return yield* walk(file);
    }
    const bytes = yield* fs.readFile(file).pipe(SkillsCommandError.mapError(`Failed to read ${file}.`, file, skill));
    return [SkillFile.make({ path: relative, mode: (stat.mode & 0o111) === 0 ? "100644" : "100755", bytes })];
  });

  const walk = Effect.fn("SkillTree.walk")(function* (
    directory: string
  ): Effect.fn.Return<ReadonlyArray<SkillFile>, SkillsCommandError> {
    const entries = yield* fs
      .readDirectory(directory)
      .pipe(SkillsCommandError.mapError(`Failed to read ${directory}.`, directory, skill));
    const files = yield* Effect.forEach(entries, (entry) => readEntry(path.join(directory, entry)), {
      concurrency: 1,
    });
    return A.flatten(files);
  });

  const files = yield* walk(skillDir);
  return A.sortWith(files, (file) => file.path, Str.Order);
});

/**
 * Hashes every file of a skill folder, and the folder as a whole.
 *
 * **Details**
 *
 * The folder hash frames each file, sorted by path, as path, mode, byte length
 * and bytes, so a changed byte, a changed mode, an added file and a missing
 * file all change it. A symbolic link counts as its target text.
 *
 * @internal
 * @param skillDir - Absolute path of the skill folder.
 * @param skill - Skill name used in failure messages.
 * @returns The folder hash with one record per file.
 * @category queries
 * @since 0.0.0
 */
export const readSkillTree = Effect.fn("SkillTree.readSkillTree")(function* (
  skillDir: string,
  skill: string
): Effect.fn.Return<SkillLockedTree, SkillsCommandError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const contents = yield* readSkillFiles(skillDir, skill);
  const files = yield* Effect.forEach(
    contents,
    ({ bytes, mode, path }) =>
      Effect.map(hashBytes(bytes, `${skill}/${path}`), (sha256) => SkillLockedFile.make({ path, mode, sha256 })),
    { concurrency: 1 }
  );
  const framed = A.flatMap(contents, ({ bytes, mode, path }) => [
    textEncoder.encode(`${path}\0${mode}\0${bytes.byteLength}\0`),
    bytes,
    textEncoder.encode("\0"),
  ]);
  const treeHash = yield* hashBytes(concatBytes(framed), skill);
  return SkillLockedTree.make({ treeHash, files });
});

/**
 * Repo-relative path of the skills lock.
 *
 * @internal
 * @category constants
 * @since 0.0.0
 */
export const SKILLS_LOCK_PATH = "skills-lock.json";

/**
 * Reads the lock as its exact text and its decoded document.
 *
 * @internal
 * @category queries
 * @since 0.0.0
 */
export const readSkillsLockDocument = Effect.fn("SkillsLock.readSkillsLockDocument")(function* (
  repoRoot: string
): Effect.fn.Return<
  { readonly document: SkillsLockDocument; readonly text: string },
  SkillsCommandError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lockPath = path.join(repoRoot, SKILLS_LOCK_PATH);
  const text = yield* fs
    .readFileString(lockPath)
    .pipe(SkillsCommandError.mapError(`Failed to read ${SKILLS_LOCK_PATH}.`, lockPath));
  const document = yield* decodeSkillsLockDocumentJson(text).pipe(
    SkillsCommandError.mapError(`${SKILLS_LOCK_PATH} is not a valid version 3 skills lock.`, lockPath)
  );
  return { document, text };
});
