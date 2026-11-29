/**
 * Root CLI command definition.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Command from "effect/cli/Command";
import { accountsCommand } from "./Accounts/index.ts";
import { agentEffectivenessCommand } from "./AgentEffectiveness/index.ts";
import { aiMetricsCommand } from "./AIMetrics/index.ts";
import { architectureCommand } from "./Architecture/index.ts";
import { cacheCommand } from "./Cache/index.ts";
import { ciCommand } from "./Ci/index.ts";
import { codegenCommand } from "./Codegen/index.ts";
import { codexCommand } from "./Codex/index.ts";
import { computeCommand } from "./Compute/index.ts";
import { corpusCommand } from "./Corpus/index.ts";
import { createPackageCommand } from "./CreatePackage/index.ts";
import { decisionsCommand } from "./Decisions/index.ts";
import { deletePackageCommand } from "./DeletePackage/index.ts";
import { docgenCommand } from "./Docgen/index.ts";
import { docsCommand } from "./Docs/index.ts";
import { drawingsCommand } from "./Drawings/index.ts";
import { effectIdiomsCommand } from "./EffectIdioms/index.ts";
import { exploreCommand } from "./Explore/index.ts";
import { fallowCommand } from "./Fallow/index.ts";
import { filesCommand } from "./Files/index.ts";
import { gateCommand } from "./Gate/index.ts";
import { gitCommand } from "./Git/index.ts";
import { githubCommand } from "./Github/index.ts";
import { goalsCommand } from "./Goals/index.ts";
import { harnessLedgerCommand } from "./HarnessLedger/index.ts";
import { historyCommand } from "./History/index.ts";
import { holdsCommand } from "./Holds/index.ts";
import { identityCommand } from "./Identity/index.ts";
import { imageCommand } from "./Image/index.ts";
import { kbCommand } from "./Kb/index.ts";
import { knowledgeCommand } from "./Knowledge/index.ts";
import { labsCommand } from "./Labs/index.ts";
import { lawsCommand } from "./Laws/index.ts";
import { lintCommand } from "./Lint/index.ts";
import { modelsCommand } from "./Models/index.ts";
import { observabilityCommand } from "./Observability/index.ts";
import { palantiriCommand } from "./Palantiri/index.ts";
import { purgeCommand } from "./Purge/index.ts";
import { qaCommand } from "./Qa/index.ts";
import { qualityCommand } from "./Quality/index.ts";
import { refsCommand } from "./Refs/index.ts";
import { researchCommand } from "./Research/index.ts";
import { reviewerCommand } from "./Reviewer/index.ts";
import { runnersCommand } from "./Runners/index.ts";
import { schemaIdiomsCommand } from "./SchemaIdioms/index.ts";
import { sessionCommand } from "./Session/index.ts";
import { skillsCommand } from "./Skills/index.ts";
import { syncDataToTsCommand } from "./SyncDataToTs/index.ts";
import { toolchainCommand } from "./Toolchain/index.ts";
import { topoSortCommand } from "./TopoSort/index.ts";
import { tsconfigSyncCommand } from "./TsconfigSync/index.ts";
import { versionSyncCommand } from "./VersionSync/index.ts";
import { worktreeCommand } from "./Worktree/index.ts";
import { yeetCommand } from "./Yeet/index.ts";

/**
 * Top-level CLI command that registers every subcommand.
 *
 * **Details**
 *
 * This is the eager reference tree: it imports every group. The bin does not run it; it dispatches
 * argv-first through the lazy manifest in `internal/dispatch/Dispatch.manifest.ts`, which imports
 * only the named group and renders the rest from static help. A new group is registered both
 * here and in that manifest; `test/dispatch-manifest.test.ts` fails until the two agree.
 *
 * **Example** (Confirm a command group is registered)
 *
 * ```ts
 * import { rootCommand } from "@beep/repo-cli/commands/Root"
 * import * as A from "effect/Array"
 *
 * const registered = A.flatMap(rootCommand.subcommands, (group) => group.commands)
 *
 * console.log(rootCommand.name) // "beep-cli"
 * console.log(A.some(registered, (command) => command.name === "knowledge")) // true
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const rootCommand = Command.make("beep-cli").pipe(
  Command.withDescription("CLI tool for managing beep-effect monorepo packages"),
  Command.withSubcommands([
    topoSortCommand,
    agentEffectivenessCommand,
    aiMetricsCommand,
    architectureCommand,
    cacheCommand,
    ciCommand,
    codexCommand,
    computeCommand,
    corpusCommand,
    decisionsCommand,
    docgenCommand,
    docsCommand,
    drawingsCommand,
    exploreCommand,
    fallowCommand,
    filesCommand,
    gitCommand,
    githubCommand,
    goalsCommand as Command.Command<"goals", {}, {}, never, never>,
    harnessLedgerCommand,
    historyCommand,
    holdsCommand,
    identityCommand,
    kbCommand,
    refsCommand,
    imageCommand,
    knowledgeCommand,
    labsCommand,
    lintCommand,
    gateCommand,
    lawsCommand,
    modelsCommand,
    observabilityCommand,
    palantiriCommand,
    qualityCommand,
    researchCommand,
    reviewerCommand,
    runnersCommand,
    sessionCommand,
    accountsCommand,
    createPackageCommand,
    deletePackageCommand,
    codegenCommand,
    purgeCommand,
    qaCommand,
    schemaIdiomsCommand,
    effectIdiomsCommand,
    skillsCommand,
    syncDataToTsCommand,
    toolchainCommand,
    tsconfigSyncCommand,
    versionSyncCommand,
    worktreeCommand as Command.Command<"worktree", {}, {}, never, never>,
    yeetCommand,
  ])
) as Command.Command<"beep-cli", {}, {}, never, never>;
