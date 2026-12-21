/**
 * `beep accounts pool`: declarative account pool plan, token capture, enrollment, and status.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { AccountsError } from "./Accounts.errors.ts";
import { formatHostPlanReport, formatHostStatusReport } from "./AccountsPool.logic.ts";
import { AccountsPool, AccountsPoolLive, DEFAULT_ACCOUNT_POOL_MANIFEST_PATH } from "./AccountsPool.service.ts";

const reportFailure = <A, R>(effect: Effect.Effect<A, AccountsError, R>) =>
  effect.pipe(
    Effect.catchTag("AccountsError", (error) =>
      Console.error(`[accounts pool] ${error.message}`).pipe(
        Effect.andThen(failWithReportedExit(`[accounts pool] ${error.message}`))
      )
    )
  );

const hostFlag = Flag.String("host").pipe(
  Flag.atLeast(0),
  Flag.withDescription("Target machine name from the manifest (repeatable; defaults to all machines)")
);

const manifestFlag = Flag.String("manifest").pipe(
  Flag.withDefault(DEFAULT_ACCOUNT_POOL_MANIFEST_PATH),
  Flag.withDescription("Path to the private account-pool.yaml manifest")
);

const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Show planned changes without writing files or modifying settings")
);

const planNameArgument = Argument.String("plan").pipe(
  Argument.withDescription("Claude plan short name from manifest.claudePlans (e.g. gmail, pm, oip, krieg)")
);

/**
 * `beep accounts pool plan`: print redacted desired changes per machine.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { accountsPoolPlanCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsPoolPlanCommand.name) // "plan"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsPoolPlanCommand = Command.make(
  "plan",
  { host: hostFlag, manifest: manifestFlag },
  Effect.fn("AccountsPool.command.plan")(function* ({ host, manifest }) {
    const program = Effect.gen(function* () {
      const service = yield* AccountsPool;
      const result = yield* service.plan({ hosts: host, manifestPath: manifest });
      for (const entry of result.hosts) {
        yield* Console.log(formatHostPlanReport(entry));
      }
      if (result.hadFailure) {
        return yield* AccountsError.make({
          reason: "io",
          message: "One or more hosts were unreachable during plan.",
        });
      }
    });
    yield* reportFailure(program);
  })
).pipe(
  Command.withDescription("Print, with every secret redacted, what enroll would write on each machine"),
  Command.provide(AccountsPoolLive)
);

/**
 * `beep accounts pool token <plan>`: capture a Claude setup-token in a PTY and store it in 1Password.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { accountsPoolTokenCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsPoolTokenCommand.name) // "token"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsPoolTokenCommand = Command.make(
  "token",
  { plan: planNameArgument, manifest: manifestFlag },
  Effect.fn("AccountsPool.command.token")(function* ({ plan, manifest }) {
    const program = Effect.gen(function* () {
      const service = yield* AccountsPool;
      const result = yield* service.token({ planName: plan, manifestPath: manifest });
      yield* Console.log(`stored ${result.reference}`);
      for (const skipped of result.skippedFiles) yield* Console.warn(`skipped ${skipped.item}: ${skipped.detail}`);
    });
    yield* reportFailure(program);
  })
).pipe(
  Command.withDescription("Run claude setup-token in a PTY and store the token in 1Password via stdin"),
  Command.provide(AccountsPoolLive)
);

/**
 * `beep accounts pool enroll`: idempotently enroll machines from the manifest.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { accountsPoolEnrollCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsPoolEnrollCommand.name) // "enroll"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsPoolEnrollCommand = Command.make(
  "enroll",
  { host: hostFlag, dryRun: dryRunFlag, manifest: manifestFlag },
  Effect.fn("AccountsPool.command.enroll")(function* ({ host, dryRun, manifest }) {
    const program = Effect.gen(function* () {
      const service = yield* AccountsPool;
      const result = yield* service.enroll({ hosts: host, dryRun, manifestPath: manifest });
      for (const entry of result.hosts) {
        yield* Console.log(formatHostPlanReport(entry));
      }
      if (result.hadFailure) {
        return yield* AccountsError.make({
          reason: "io",
          message: "One or more hosts were unreachable or failed during enroll.",
        });
      }
    });
    yield* reportFailure(program);
  })
).pipe(
  Command.withDescription("Apply T3 Code instances, MCP servers, failover, and CLI wrappers to target machines"),
  Command.provide(AccountsPoolLive)
);

/**
 * `beep accounts pool status`: read back T3 Code instance presence and Claude plan tiers per machine.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { accountsPoolStatusCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsPoolStatusCommand.name) // "status"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsPoolStatusCommand = Command.make(
  "status",
  { host: hostFlag, manifest: manifestFlag },
  Effect.fn("AccountsPool.command.status")(function* ({ host, manifest }) {
    const program = Effect.gen(function* () {
      const service = yield* AccountsPool;
      const result = yield* service.status({ hosts: host, manifestPath: manifest });
      for (const entry of result.hosts) {
        yield* Console.log(formatHostStatusReport(entry));
      }
      if (result.hadFailure) {
        return yield* AccountsError.make({
          reason: "io",
          message: "One or more hosts were unreachable during status.",
        });
      }
    });
    yield* reportFailure(program);
  })
).pipe(
  Command.withDescription("Report instance presence and Claude subscription tier per machine"),
  Command.provide(AccountsPoolLive)
);

/**
 * `beep accounts pool`: subcommand group managing the declarative fleet account pool.
 *
 * **Example** (Read the subcommand group name)
 *
 * ```ts
 * import { accountsPoolCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsPoolCommand.name) // "pool"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsPoolCommand = Command.make("pool", {}, () =>
  Console.log("Run `beep accounts pool --help` to see plan, token, enroll, and status subcommands.")
).pipe(
  Command.withDescription("Declarative account pool management: plan, token, enroll, and status"),
  Command.withSubcommands([
    accountsPoolPlanCommand,
    accountsPoolTokenCommand,
    accountsPoolEnrollCommand,
    accountsPoolStatusCommand,
  ])
);
