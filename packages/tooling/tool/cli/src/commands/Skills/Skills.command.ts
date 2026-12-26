/**
 * Command line of the skills check.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { findRepoRoot } from "@beep/repo-utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { checkSkills } from "./Skills.check.ts";
import { SkillsCommandError } from "./Skills.errors.ts";

const reportFailure = Effect.fn("Skills.reportFailure")(function* (error: { readonly message: string }) {
  yield* Console.error(`skills:check: ${error.message}`);
  return yield* failWithReportedExit(`skills:check: ${error.message}`);
});

const skillsCheckCommand = Command.make(
  "check",
  {
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Renew skills-lock.json, the Codex rows and the .agents/skills link from the skill files")
    ),
  },
  Effect.fn(function* ({ write }) {
    yield* findRepoRoot().pipe(
      SkillsCommandError.mapError("Failed to locate the repository root."),
      Effect.flatMap((repoRoot) => checkSkills(repoRoot, write)),
      Effect.catchTags({
        SkillFrontmatterError: reportFailure,
        SkillsDriftError: reportFailure,
        SkillsCommandError: reportFailure,
      })
    );
  })
).pipe(Command.withDescription("Check every skill file against skills-lock.json, its front matter and the mirrors"));

/**
 * Skills command group.
 *
 * **Example** (Create the skills command runner)
 *
 * ```ts
 * import { skillsCommand } from "@beep/repo-cli/commands/Skills"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect";
 * const run = Command.run(skillsCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const skillsCommand = Command.make("skills", {}, () =>
  Console.log("Skills commands:\n- bun run beep skills check\n- bun run beep skills check --write")
).pipe(
  Command.withDescription("Manage repo-local Claude and Codex skill mirrors"),
  Command.withSubcommands([skillsCheckCommand])
);
