/**
 * The issue reported by the Agent Skills frontmatter check that
 * `beep skills check` runs over every installed `.claude/skills/<name>/SKILL.md`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Skills/SkillFrontmatter.schemas");

/**
 * One frontmatter violation in an installed skill.
 *
 * **Example** (Describe a non-spec key)
 *
 * ```ts
 * import { SkillFrontmatterIssue } from "@beep/repo-cli/commands/Skills"
 *
 * const issue = SkillFrontmatterIssue.make({ skill: "yeet", message: "Unexpected key \"version\"" })
 * console.log(issue.skill) // "yeet"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillFrontmatterIssue extends S.Opaque<SkillFrontmatterIssue, { readonly brand: unique symbol }>()(
  S.Struct({
    skill: S.String,
    message: S.String,
  }).pipe(
    $I.annoteSchema("SkillFrontmatterIssue", {
      title: "Skill Frontmatter Issue",
      description: "A SKILL.md frontmatter block that violates the Agent Skills format or the Claude Code extensions.",
    })
  )
) {}
