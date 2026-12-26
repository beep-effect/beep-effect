/**
 * The `beep docs` command group.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { findRepoRoot } from "@beep/repo-utils/Root";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import { readDeadDocReferences } from "./DocsLinks.ts";

const $I = $RepoCliId.create("commands/Docs/Docs.command");

/**
 * The root command whose tree names every known `beep` command.
 *
 * **Details**
 *
 * The bin provides the eager tree of `commands/Root.ts` to the groups that declare the
 * `command-tree` runtime service, so this group never imports the root that registers it.
 *
 * **Example** (Provide a command tree)
 *
 * ```ts import.meta.vitest name="Provide a command tree"
 * import { CommandTree } from "@beep/repo-cli/commands/Docs"
 * import * as Command from "effect/cli/Command"
 * import * as Effect from "effect/Effect"
 *
 * const named = Effect.map(CommandTree, (root) => root.name)
 *
 * Effect.runSync(Effect.provideService(named, CommandTree, Command.make("beep"))) // => "beep"
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()($I`CommandTree`) {}

const docsLinksCommand = Command.make(
  "links",
  {},
  Effect.fn("Docs.links")(function* () {
    const repoRoot = yield* findRepoRoot();
    const root = yield* CommandTree;
    const { documents, findings } = yield* readDeadDocReferences(repoRoot, root);
    yield* Effect.forEach(findings, ({ file, line, message }) => Console.error(`${file}:${line} ${message}`), {
      concurrency: 1,
      discard: true,
    });
    yield* Console.log(`[docs:links] documents=${documents} findings=${A.length(findings)}`);
    if (A.isReadonlyArrayNonEmpty(findings)) {
      return yield* failWithReportedExit("docs links: a document names a missing file or an unknown command.");
    }
  })
).pipe(Command.withDescription("Refuse dead relative links and unknown `bun run beep` commands in live documents"));

/**
 * Command group for checks over the repository's live documents.
 *
 * **Example** (Read the group name)
 *
 * ```ts import.meta.vitest name="Read the group name"
 * import { docsCommand } from "@beep/repo-cli/commands/Docs"
 *
 * docsCommand.name // => "docs"
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const docsCommand = Command.make("docs").pipe(
  Command.withDescription("Check the repository's live documents"),
  Command.withSubcommands([docsLinksCommand])
);
