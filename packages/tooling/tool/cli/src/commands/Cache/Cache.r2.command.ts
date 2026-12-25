/**
 * `beep cache r2` fleet enrollment command.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { CacheCommandError } from "./Cache.errors.ts";
import { runCacheR2Fleet } from "./Cache.r2.fleet.ts";
import { CacheR2FleetRequest } from "./Cache.r2.schemas.ts";

const renderFailure = <A, E, R>(effect: Effect.Effect<A, E | CacheCommandError, R>) =>
  effect.pipe(
    Effect.catchIf(S.is(CacheCommandError), (error) =>
      Console.error(error.message).pipe(Effect.andThen(failWithReportedExit(error.message)))
    )
  );

const cacheR2FleetCommand = Command.make(
  "fleet",
  {
    roots: Argument.String("roots").pipe(
      Argument.atLeast(1),
      Argument.withDescription("Parent directory containing clones, or one clone")
    ),
    apply: Flag.Boolean("apply").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Apply reference-only enrollment; default is a read-only plan")
    ),
    output: Flag.Path("output", { pathType: "file" }).pipe(
      Flag.optional,
      Flag.withDescription("Private sanitized receipt; never contains credentials or refs")
    ),
  },
  Effect.fn("CacheR2.fleetCommand")(function* ({ roots, apply, output }) {
    const path = yield* Path.Path;
    const result = yield* runCacheR2Fleet(
      CacheR2FleetRequest.make({
        roots,
        apply,
        output,
        workstation: path.join(process.cwd(), "packages/tooling/infra/turbo-cache/r2-pilot/workstation.sh"),
      })
    );
    yield* Console.log(A.join(result.lines, "\n"));
    if (result.blocked) return yield* failWithReportedExit("Fleet enrollment blocked for at least one checkout.");
  }, renderFailure)
).pipe(Command.withDescription("Enroll existing Beep clones and registered worktrees without changing source"));

/**
 * R2 host-cache fleet enrollment command group.
 *
 * **Details**
 * Replaces the retired `infra/r2-cache/fleet.py`.
 *
 * **Example** (Reference the R2 command group)
 * ```ts
 * import { cacheR2Command } from "@beep/repo-cli/test/Cache"
 * console.assert(cacheR2Command.name === "r2")
 * ```
 *
 * @internal
 * @category commands
 * @since 0.0.0
 */
export const cacheR2Command = Command.make("r2", {}, () => Console.log("cache r2 commands: fleet")).pipe(
  Command.withDescription("R2 host-cache fleet enrollment"),
  Command.withSubcommands([cacheR2FleetCommand])
);
