/**
 * The `skills-lock.json` document: where each vendored skill came from and the exact files it holds.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit, Sha256Hex } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Skills/SkillsLock.schemas");

/**
 * **Example** (Tell a locked skill from an open one)
 *
 * ```ts import.meta.vitest name="Tell a locked skill from an open one"
 * import { LockedSkill } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * const isLocked = S.is(LockedSkill)
 *
 * isLocked("teach") // => true
 * isLocked("yeet") // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const LockedSkill = LiteralKit([
  "adhd",
  "better-ui",
  "extract-taste",
  "grill-me",
  "improve",
  "interface-design",
  "portless",
  "shadcn",
  "teach",
  "turborepo",
  "ui-sdk",
]).pipe(
  $I.annoteSchema("LockedSkill", {
    description: "Skill whose files must stay locked: every vendored one, and adhd, which has no recorded upstream.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type LockedSkill = typeof LockedSkill.Type;

const SkillFileMode = LiteralKit(["100644", "100755", "120000"]).pipe(
  $I.annoteSchema("SkillFileMode", {
    description: "Git file mode of a skill file: regular, executable or symbolic link.",
  })
);

/**
 * **Example** (Reject an abbreviated revision)
 *
 * ```ts import.meta.vitest name="Reject an abbreviated revision"
 * import { SkillGitRevision } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * const isRevision = S.is(SkillGitRevision)
 *
 * isRevision("91f21dfe1328585670275781b4525fff2507f917") // => true
 * isRevision("main") // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SkillGitRevision = S.String.check(
  S.isPattern(
    /^[0-9a-f]{40}$/u,
    $I.annote("SkillGitRevisionCheck", {
      description: "A complete 40-character lowercase hexadecimal Git commit revision.",
      message: "Expected a complete 40-character lowercase Git revision",
    })
  )
).pipe(
  S.brand("SkillGitRevision"),
  $I.annoteSchema("SkillGitRevision", {
    description: "Complete Git commit revision a vendored skill was taken from.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type SkillGitRevision = typeof SkillGitRevision.Type;

/**
 * **Example** (Record one file)
 *
 * ```ts import.meta.vitest name="Record one file"
 * import { SkillLockedFile } from "@beep/repo-cli/commands/Skills/SkillsLock.schemas"
 * import * as S from "effect/Schema"
 *
 * S.is(SkillLockedFile)({ path: "SKILL.md", mode: "100644", sha256: "short" }) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillLockedFile extends S.Opaque<SkillLockedFile, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.NonEmptyString,
    mode: SkillFileMode,
    sha256: Sha256Hex,
  }).pipe(
    $I.annoteSchema("SkillLockedFile", {
      description: "Path, mode and content digest of one file in a locked skill folder.",
    })
  )
) {}

/**
 * **Example** (Reject a tree without files)
 *
 * ```ts import.meta.vitest name="Reject a tree without files"
 * import { SkillLockedTree } from "@beep/repo-cli/commands/Skills/SkillsLock.schemas"
 * import * as S from "effect/Schema"
 *
 * S.is(SkillLockedTree)({ treeHash: "short" }) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillLockedTree extends S.Opaque<SkillLockedTree, { readonly brand: unique symbol }>()(
  S.Struct({
    treeHash: Sha256Hex,
    files: S.Array(SkillLockedFile),
  }).pipe(
    $I.annoteSchema("SkillLockedTree", {
      description: "The one hash of a skill folder and the files behind it, sorted by path.",
    })
  )
) {}

/**
 * **Example** (Read the identifier)
 *
 * ```ts import.meta.vitest name="Read the identifier"
 * import { SkillLicense } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * S.is(SkillLicense)({ spdxId: "MIT" }) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillLicense extends S.Opaque<SkillLicense, { readonly brand: unique symbol }>()(
  S.Struct({
    spdxId: S.NonEmptyString,
    path: S.NonEmptyString,
    sha256: Sha256Hex,
  }).pipe(
    $I.annoteSchema("SkillLicense", {
      description: "SPDX id, upstream path and digest of the license a vendored skill was taken under.",
    })
  )
) {}

/**
 * **Example** (A vendored entry needs its origin)
 *
 * ```ts import.meta.vitest name="A vendored entry needs its origin"
 * import { VendoredSkillLockEntry } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * S.is(VendoredSkillLockEntry)({ _tag: "vendored" }) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class VendoredSkillLockEntry extends S.Opaque<VendoredSkillLockEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    _tag: S.tag("vendored"),
    repository: S.NonEmptyString,
    treePath: S.NonEmptyString,
    commit: SkillGitRevision,
    license: SkillLicense,
    tree: SkillLockedTree,
  }).pipe(
    $I.annoteSchema("VendoredSkillLockEntry", {
      description: "A skill taken from another repository: origin, commit, license and locked files.",
    })
  )
) {}

/**
 * **Example** (A repo-authored skill)
 *
 * ```ts import.meta.vitest name="A repo-authored skill"
 * import { LocalSkillLockEntry } from "@beep/repo-cli/commands/Skills"
 *
 * LocalSkillLockEntry.make({})._tag // => "local"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class LocalSkillLockEntry extends S.Opaque<LocalSkillLockEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    _tag: S.tag("local"),
    tree: S.optionalKey(SkillLockedTree),
  }).pipe(
    $I.annoteSchema("LocalSkillLockEntry", {
      description: "A skill without a recorded upstream commit; its files are locked only when it carries a tree.",
    })
  )
) {}

/**
 * **Example** (Tell the two kinds apart)
 *
 * ```ts import.meta.vitest name="Tell the two kinds apart"
 * import { LocalSkillLockEntry, SkillsLockEntry } from "@beep/repo-cli/commands/Skills"
 *
 * SkillsLockEntry.guards.local(LocalSkillLockEntry.make({})) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SkillsLockEntry = S.Union([VendoredSkillLockEntry, LocalSkillLockEntry]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("SkillsLockEntry", {
    description: "One installed skill, vendored or local.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type SkillsLockEntry = typeof SkillsLockEntry.Type;

/**
 * **Example** (An empty lock)
 *
 * ```ts import.meta.vitest name="An empty lock"
 * import { SkillsLockDocument } from "@beep/repo-cli/commands/Skills"
 *
 * SkillsLockDocument.make({ version: 3, skills: {} }).version // => 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillsLockDocument extends S.Opaque<SkillsLockDocument, { readonly brand: unique symbol }>()(
  S.Struct({
    version: S.Literal(3),
    skills: S.Record(S.String, SkillsLockEntry),
  }).pipe(
    $I.annoteSchema("SkillsLockDocument", {
      description: "Every installed skill by folder name.",
    })
  )
) {}

/**
 * Decodes the lock from its JSON text and refuses keys the schema does not know.
 *
 * **Example** (Build the decode effect)
 *
 * ```ts import.meta.vitest name="Build the decode effect"
 * import { decodeSkillsLockDocumentJson } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(decodeSkillsLockDocumentJson('{"version": 3, "skills": {}}')) // => true
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const decodeSkillsLockDocumentJson = S.decodeUnknownEffect(S.fromJsonString(SkillsLockDocument), {
  onExcessProperty: "error",
});
