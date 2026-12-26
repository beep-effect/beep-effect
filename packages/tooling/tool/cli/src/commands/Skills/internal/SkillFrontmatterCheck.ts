/**
 * Agent Skills frontmatter check over the installed `.claude/skills` tree.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { decodeAgentSkillFrontmatterStrict } from "@beep/ai-sync";
import { $RepoCliId } from "@beep/identity/packages";
import { FrontmatterSource } from "@beep/markdown/FrontmatterSource";
import { Frontmatter } from "@beep/markdown/MarkdownNode";
import { YamlFrontmatter } from "@beep/markdown/YamlFrontmatter";
import { errorMessage } from "@beep/repo-cli-kit/cli/Timing";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { SkillFrontmatterIssue } from "../SkillFrontmatter.schemas.ts";
import { SkillsCommandError } from "../Skills.errors.ts";
import type { FrontmatterSourceBlock } from "@beep/markdown/FrontmatterSource";

const $I = $RepoCliId.create("commands/Skills/internal/SkillFrontmatterCheck");

const RECOMMENDED_LINE_LIMIT = 500;

class SkillFrontmatterReport extends S.Opaque<SkillFrontmatterReport, { readonly brand: unique symbol }>()(
  S.Struct({
    issues: S.Array(SkillFrontmatterIssue),
    advisories: S.Array(S.Struct({ skill: S.String, lines: S.Int, limit: S.Int })),
  }).pipe(
    $I.annoteSchema("SkillFrontmatterReport", {
      description: "Front matter that breaks the format, and SKILL.md files longer than the recommended limit.",
    })
  )
) {}

const countLines = (text: string): number =>
  Str.isEmpty(text) ? 0 : A.length(Str.split(text, "\n")) - (Str.endsWith("\n")(text) ? 1 : 0);

const blockIssue = (skill: string, block: FrontmatterSourceBlock): Effect.Effect<O.Option<string>> =>
  YamlFrontmatter.decode(Frontmatter.make({ format: block.format, value: block.value })).pipe(
    Effect.flatMap(decodeAgentSkillFrontmatterStrict),
    Effect.map((decoded) =>
      decoded.name === skill
        ? O.none()
        : O.some(`frontmatter name "${decoded.name}" must match the skill directory name "${skill}".`)
    ),
    Effect.catchTags({
      FrontmatterFormatMismatchError: (error) =>
        Effect.succeedSome(`SKILL.md frontmatter is ${error.actual}; the Agent Skills format requires a YAML block.`),
      FrontmatterDecodeError: (error) =>
        Effect.succeedSome(`Invalid YAML frontmatter (${errorMessage(error.cause, String(error.cause))}).`),
      SchemaError: (error) => Effect.succeedSome(error.message),
    })
  );

/**
 * Check every installed skill's `SKILL.md` against the Agent Skills format.
 *
 * **Details**
 *
 * Each skill contributes at most one finding: a missing frontmatter block, a
 * block fenced as JSON or TOML instead of YAML, a frontmatter block that fails
 * strict decoding (unknown keys, bad name
 * grammar, over-long fields, non-string metadata), or a `name` that differs
 * from its directory. Vendored and repo-authored skills are held to the same
 * format. An unreadable YAML block is named by the engine's own diagnostic,
 * because the decode error names only the format. A file longer than the 500
 * lines the specification recommends contributes an advisory, not an issue.
 *
 * **Example** (Check two installed skills)
 *
 * ```ts
 * import { checkInstalledSkills } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 *
 * const program = checkInstalledSkills("/repo/.claude/skills", ["yeet", "grill-me"])
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param skillsDir - Absolute path of the installed skills root.
 * @param names - Installed skill directory names to check.
 * @returns The issues and advisories collected across every named skill.
 * @category validation
 * @since 0.0.0
 */
export const checkInstalledSkills = Effect.fn("Skills.checkInstalledSkills")(function* (
  skillsDir: string,
  names: ReadonlyArray<string>
): Effect.fn.Return<SkillFrontmatterReport, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const issues: Array<SkillFrontmatterIssue> = [];
  const advisories: Array<SkillFrontmatterReport["advisories"][number]> = [];

  for (const skill of names) {
    const skillFile = path.join(skillsDir, skill, "SKILL.md");
    const raw = yield* fs
      .readFileString(skillFile)
      .pipe(SkillsCommandError.mapError(`Failed to read ${skillFile}.`, skillFile, skill));
    const lines = countLines(raw);
    if (lines > RECOMMENDED_LINE_LIMIT) {
      advisories.push({ skill, lines, limit: RECOMMENDED_LINE_LIMIT });
    }
    const issue = yield* O.match(O.fromUndefinedOr(FrontmatterSource.split(raw).frontmatter), {
      onNone: () => Effect.succeedSome("SKILL.md has no YAML frontmatter block."),
      onSome: (block) => blockIssue(skill, block),
    });
    if (O.isSome(issue)) {
      issues.push(SkillFrontmatterIssue.make({ skill, message: issue.value }));
    }
  }

  return SkillFrontmatterReport.make({ issues, advisories });
});
