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
 */
export { decodeCodexSkillsConfig, renderCodexConfigWithSkills, renewCodexConfig } from "./CodexSkillsConfig.ts"
/**
 * The issue model of the Agent Skills frontmatter check.
 *
 * @category schemas
 */
export { SkillFrontmatterIssue } from "./SkillFrontmatter.schemas.ts"
/**
 * The check behind `skills check`.
 *
 * @category use-cases
 */
export { checkSkills } from "./Skills.check.ts"
/**
 * Command definitions for repo-local skills management.
 *
 * @category commands
 */
export { skillsCommand } from "./Skills.command.ts"
/**
 * Typed errors for repo-local skills management.
 *
 * @category errors
 */
export { SkillFrontmatterError, SkillsCommandError, SkillsDriftError } from "./Skills.errors.ts"
/**
 * Schemas of `skills-lock.json`.
 *
 * @category schemas
 */
export {
  decodeSkillsLockDocumentJson,
  LocalSkillLockEntry,
  LockedSkill,
  SkillGitRevision,
  SkillLicense,
  SkillsLockDocument,
  SkillsLockEntry,
  VendoredSkillLockEntry
} from "./SkillsLock.schemas.ts"
