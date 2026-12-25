/**
 * Tagged errors for the skills command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { messageWithCause } from "@beep/repo-cli-kit/cli/CommandErrorFields";
import { OpaqueDefect } from "@beep/repo-cli-kit/schema/OpaqueDefect";
import { Err } from "@beep/utils";
import { dual } from "effect/Function";
import * as S from "effect/Schema";
import { SkillFrontmatterIssue } from "./SkillFrontmatter.schemas.ts";

const $I = $RepoCliId.create("commands/Skills/Skills.errors");

const makeSkillsCommandError = (cause: unknown, message: string, file?: string, skill?: string): SkillsCommandError => {
  const fields: {
    cause: unknown;
    file?: string;
    message: string;
    skill?: string;
  } = {
    cause,
    message,
  };
  if (file !== undefined) {
    fields.file = file;
  }
  if (skill !== undefined) {
    fields.skill = skill;
  }
  return SkillsCommandError.make(fields);
};

/**
 * Operational error while reading, hashing, or writing repo-local skills.
 *
 * **Example** (Make skills command error)
 *
 * ```ts
 * import { SkillsCommandError } from "@beep/repo-cli/commands/Skills"
 *
 * const error = SkillsCommandError.make({ message: "Repository quality check failed" })
 * console.log(error.message.includes("failed")) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export class SkillsCommandError extends S.TaggedError<SkillsCommandError, { readonly brand: unique symbol }>(
  $I`SkillsCommandError`
)(
  "SkillsCommandError",
  {
    message: S.String,
    file: S.optionalKey(S.String),
    skill: S.optionalKey(S.String),
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<SkillsCommandError>("SkillsCommandError", {
    title: "Skills Command Error",
    description: "Failed to read, hash, or write repo-local skill configuration.",
  })
) {
  /**
   * Construct a skills command error from an underlying cause.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string, file?: string, skill?: string): SkillsCommandError;
    (message: string, file?: string, skill?: string): (cause: unknown) => SkillsCommandError;
  } = dual(
    4,
    (cause: unknown, message: string, file?: string, skill?: string): SkillsCommandError =>
      makeSkillsCommandError(cause, message, file, skill)
  );

  static readonly mapError = Err.mapCauseError<SkillsCommandError, [message: string, file?: string, skill?: string]>(
    (cause, message, file, skill) => makeSkillsCommandError(cause, messageWithCause(message, cause), file, skill)
  );
}

/**
 * **Example** (Make skills drift error)
 *
 * ```ts
 * import { SkillsDriftError } from "@beep/repo-cli/commands/Skills"
 *
 * const error = SkillsDriftError.make({ driftCount: 2, message: "Repository quality check failed" })
 * console.log(error.message.includes("failed")) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export class SkillsDriftError extends S.TaggedError<SkillsDriftError, { readonly brand: unique symbol }>(
  $I`SkillsDriftError`
)(
  "SkillsDriftError",
  {
    message: S.String,
    driftCount: S.Finite,
  },
  $I.annoteError<SkillsDriftError>("SkillsDriftError", {
    title: "Skills Drift Error",
    description: "Repo-local skill drift was detected while running in check mode.",
  })
) {
  /**
   * Construct a skills drift error from a drift count and message.
   *
   * @category constructors
   */
  static readonly new: {
    (driftCount: number, message: string): SkillsDriftError;
    (message: string): (driftCount: number) => SkillsDriftError;
  } = dual(
    2,
    (driftCount: number, message: string): SkillsDriftError =>
      SkillsDriftError.make({
        driftCount,
        message,
      })
  );

  static readonly mapError = Err.mapToError<SkillsDriftError, [driftCount: number, message: string]>(
    (driftCount, message) => SkillsDriftError.new(driftCount, message)
  );
}

/**
 * Installed skills whose `SKILL.md` frontmatter violates the Agent Skills
 * format or the Claude Code extension keys.
 *
 * **Details**
 *
 * Raised by `beep skills check` with and without `--write`, for every installed
 * skill: no command rewrites a skill's frontmatter, so the fix is to edit the
 * skill (repo extras go under `metadata`).
 *
 * **Example** (Build the error from a report)
 *
 * ```ts
 * import { SkillFrontmatterError, SkillFrontmatterIssue } from "@beep/repo-cli/commands/Skills"
 *
 * const error = SkillFrontmatterError.new([
 *   SkillFrontmatterIssue.make({ skill: "yeet", message: "Unexpected key \"version\"" }),
 * ])
 * console.log(error.issues.length) // 1
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class SkillFrontmatterError extends S.TaggedError<SkillFrontmatterError, { readonly brand: unique symbol }>(
  $I`SkillFrontmatterError`
)(
  "SkillFrontmatterError",
  {
    message: S.String,
    issues: S.Array(SkillFrontmatterIssue),
  },
  $I.annoteError<SkillFrontmatterError>("SkillFrontmatterError", {
    title: "Skill Frontmatter Error",
    description: "One or more installed skills carry frontmatter outside the Agent Skills format.",
  })
) {
  /**
   * Construct the error from the issues a frontmatter check collected.
   *
   * @param issues - Every frontmatter issue the check found, one per skill.
   * @returns The error carrying those issues and a one-line summary message.
   * @category constructors
   */
  static readonly new = (issues: ReadonlyArray<SkillFrontmatterIssue>): SkillFrontmatterError =>
    SkillFrontmatterError.make({
      issues,
      message: `${issues.length} skill frontmatter issue(s); repo extras belong under metadata.`,
    });
}
