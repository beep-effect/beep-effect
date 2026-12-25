/**
 * The commands that say which session is the orchestrator and pass the role on.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { identity, pipe } from "effect/Function";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { emptyWhenNotFound, resolveWorkstationStateDir } from "../../internal/state/WorkstationState.ts";
import { OrchestratorError } from "./Orchestrator.errors.ts";

const $I = $RepoCliId.create("commands/Orchestrator/Orchestrator.command");

class RoleRecord extends S.Opaque<RoleRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    holder: S.OptionFromNullOr(S.NonEmptyString),
    schemaVersion: S.Literal("beep-orchestrator-role/v1"),
    since: S.DateTimeUtcFromString,
  }).pipe($I.annoteSchema("RoleRecord", { description: "Who holds the orchestrator role, and since when." }))
) {}

const RoleRecordJson = S.fromJsonString(RoleRecord);
const decodeRecord = S.decodeEffect(RoleRecordJson);
const encodeRecord = S.encodeEffect(RoleRecordJson);

const recordNumber = (name: string) =>
  pipe(
    Str.match(name, /^(\d+)\.json$/u),
    O.flatMap((found) => A.get(found, 1)),
    O.flatMap(Num.parse)
  );

const FREE = "The role is free.";

const describe = ({ holder, since }: RoleRecord) =>
  O.match(holder, {
    onNone: () => FREE,
    onSome: (id) => `${id} holds the role since ${DateTime.formatIso(since)}.`,
  });

const readRole = Effect.fn("Orchestrator.readRole")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* resolveWorkstationStateDir({
    override: "BEEP_ORCHESTRATOR_STATE_ROOT",
    store: "orchestrator",
  });
  const names = yield* fs.readDirectory(folder).pipe(emptyWhenNotFound(identity));
  const newest = A.reduce(A.getSomes(A.map(names, recordNumber)), 0, Num.max);
  const next = path.join(folder, `${newest + 1}.json`);
  if (newest === 0) return { folder, holder: O.none<string>(), next, summary: FREE };
  const file = path.join(folder, `${newest}.json`);
  const record = yield* fs.readFileString(file).pipe(
    Effect.flatMap(decodeRecord),
    Effect.mapError(({ message }) =>
      OrchestratorError.make({
        message: `The role record ${file} cannot be read, so its holder is unknown. Repair or remove that file. ${message}`,
      })
    )
  );
  return { folder, holder: record.holder, next, summary: describe(record) };
});

type Role = Effect.Success<ReturnType<typeof readRole>>;

const writeRole = Effect.fn("Orchestrator.writeRole")(function* (role: Role, holder: O.Option<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const since = yield* DateTime.now;
  const record = RoleRecord.make({ holder, schemaVersion: "beep-orchestrator-role/v1", since });
  const text = yield* encodeRecord(record);
  yield* fs.makeDirectory(role.folder, { mode: 0o700, recursive: true });
  const drafts = yield* fs.makeTempDirectoryScoped({ directory: role.folder, prefix: "draft-" });
  const draft = path.join(drafts, "record.json");
  yield* fs.writeFileString(draft, text, { mode: 0o600 });
  yield* fs.link(draft, role.next).pipe(
    Effect.catchReason("PlatformError", "AlreadyExists", () =>
      Effect.fail(
        OrchestratorError.make({
          message: "Another session changed the role first, so nothing is changed. Run the command again.",
        })
      )
    )
  );
  return yield* Console.log(describe(record));
}, Effect.scoped);

const callerId = Config.NonEmptyString("T3CODE_THREAD_ID").pipe(
  Config.orElse(() => Config.NonEmptyString("CLAUDE_CODE_SESSION_ID")),
  Config.orElse(() => Config.NonEmptyString("CODEX_THREAD_ID")),
  Effect.mapError(() =>
    OrchestratorError.make({
      message: "This session has no id: set T3CODE_THREAD_ID, CLAUDE_CODE_SESSION_ID or CODEX_THREAD_ID.",
    })
  )
);

const printRole = Effect.fn("Orchestrator.printRole")(function* () {
  const { summary } = yield* readRole();
  return yield* Console.log(summary);
});

const claimRole = Effect.fn("Orchestrator.claimRole")(function* (replaced: O.Option<string>) {
  const caller = yield* callerId;
  const role = yield* readRole();
  if (O.contains(role.holder, caller)) return yield* Console.log(role.summary);
  if (O.isSome(role.holder) && !O.contains(replaced, role.holder.value)) {
    return yield* OrchestratorError.make({
      message: `${role.summary} To take it over, run: beep orchestrator claim --replace ${role.holder.value}`,
    });
  }
  return yield* writeRole(role, O.some(caller));
});

const passRole = Effect.fn("Orchestrator.passRole")(function* (next: O.Option<string>) {
  const caller = yield* callerId;
  const role = yield* readRole();
  if (!O.contains(role.holder, caller)) {
    return yield* OrchestratorError.make({
      message: `${role.summary} Only its holder can pass it on, and this session is ${caller}.`,
    });
  }
  return yield* writeRole(role, next);
});

const whoCommand = Command.make("who", {}, printRole).pipe(
  Command.withDescription("Print which session holds the role.")
);

const claimCommand = Command.make(
  "claim",
  {
    replace: Flag.String("replace").pipe(
      Flag.withDescription("The id of the session that holds the role now, to take it over"),
      Flag.optional
    ),
  },
  ({ replace }) => claimRole(replace)
).pipe(Command.withDescription("Take the role for this session."));

const releaseCommand = Command.make("release", {}, () => passRole(O.none())).pipe(
  Command.withDescription("Give the role up. Only for its holder.")
);

const handoverCommand = Command.make(
  "handover",
  {
    to: Flag.String("to").pipe(
      Flag.withSchema(S.NonEmptyString),
      Flag.withDescription("The id of the session that gets the role")
    ),
  },
  ({ to }) => passRole(O.some(to))
).pipe(Command.withDescription("Give the role to another session. Only for its holder."));

/**
 * Says which session is the orchestrator and passes the role on, for one workstation.
 *
 * **Details**
 *
 * Each change writes a new numbered file under the state folder, and the highest
 * number is the present state. A change that finds its number taken refuses, so
 * two sessions never hold the role at once. A record that cannot be read is an
 * error and never a free role. `BEEP_ORCHESTRATOR_STATE_ROOT` moves the folder.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { orchestratorCommand } from "@beep/repo-cli/commands/Orchestrator/Orchestrator.command"
 *
 * orchestratorCommand.name // => "orchestrator"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const orchestratorCommand = Command.make("orchestrator").pipe(
  Command.withDescription("Show, take and pass on the orchestrator role of this workstation."),
  Command.withSubcommands([whoCommand, claimCommand, releaseCommand, handoverCommand])
);
