/**
 * Skills command exports.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * The managed skill rows of the Codex config.
 *
 * @category utilities
 * @since 0.0.0
 */
export { decodeCodexSkillsConfig, renderCodexConfigWithSkills, renewCodexConfig } from "./CodexSkillsConfig.ts";
/**
 * The issue model of the Agent Skills frontmatter check.
 *
 * @category schemas
 * @since 0.0.0
 */
export { SkillFrontmatterIssue } from "./SkillFrontmatter.schemas.ts";
/**
 * The check behind `skills check`.
 *
 * @category use-cases
 * @since 0.0.0
 */
export { checkSkills } from "./Skills.check.ts";
/**
 * Command definitions for repo-local skills management.
 *
 * @category commands
 * @since 0.0.0
 */
export { skillsCommand } from "./Skills.command.ts";
/**
 * Typed errors for repo-local skills management.
 *
 * @category errors
 * @since 0.0.0
 */
export { SkillFrontmatterError, SkillsCommandError, SkillsDriftError } from "./Skills.errors.ts";
/**
 * Schemas of `skills-lock.json`.
 *
 * @category schemas
 * @since 0.0.0
 */
export {
  decodeSkillsLockDocumentJson,
  LocalSkillLockEntry,
  LockedSkill,
  SkillGitRevision,
  SkillLicense,
  SkillsLockDocument,
  SkillsLockEntry,
  VendoredSkillLockEntry,
} from "./SkillsLock.schemas.ts";
