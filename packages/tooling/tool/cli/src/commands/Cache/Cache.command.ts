/**
 * Turbo cache runtime execution, lint profile, remote-read setup and R2 fleet commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { readContainedFileBytesNoFollow, writeContainedFileString } from "@beep/repo-cli-kit/cli/FsGuards";
import { TurboCacheEnvName } from "@beep/repo-cli-kit/cli/TurboCache";
import { A, Str } from "@beep/utils";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { CacheCommandError } from "./Cache.errors.ts";
import { verifyCacheIdentityLintProfile, writeCacheIdentityLintProfile } from "./Cache.profile.ts";
import { cacheR2Command } from "./Cache.r2.command.ts";
import { runCacheRuntimeTasks } from "./Cache.runtime.ts";
import { CacheRemoteReadsRequest } from "./Cache.schemas.ts";

const decodeRuntimeArguments = S.decodeUnknownEffect(S.Array(S.String));

const renderCacheFailure = <A, R>(effect: Effect.Effect<A, CacheCommandError, R>) =>
  effect.pipe(
    Effect.catchTag("CacheCommandError", (error) =>
      Console.error(error.message).pipe(Effect.andThen(failWithReportedExit(error.message)))
    )
  );

const cacheProfileCommand = Command.make(
  "profile",
  { write: Flag.Boolean("write").pipe(Flag.withDefault(false)) },
  ({ write }) =>
    Effect.gen(function* () {
      if (write) yield* writeCacheIdentityLintProfile(process.cwd());
      else yield* verifyCacheIdentityLintProfile(process.cwd());
      yield* Console.log(
        write ? "Identity lint candidate profile written." : "Identity lint candidate profile is current."
      );
    }).pipe(renderCacheFailure)
).pipe(Command.withDescription("Check generated identity lint profile freshness, or regenerate with --write"));

const cacheExecuteCommand = Command.make(
  "execute",
  { args: Argument.String("args").pipe(Argument.variadic) },
  ({ args }) =>
    decodeRuntimeArguments(args).pipe(
      CacheCommandError.mapError("Runtime execution arguments must be strings."),
      Effect.flatMap((values) => runCacheRuntimeTasks(process.cwd(), values)),
      renderCacheFailure,
      Effect.flatMap((exitCode) =>
        exitCode === 0 ? Effect.void : failWithReportedExit("Native Turbo execution failed.", exitCode)
      )
    )
).pipe(Command.withDescription("Execute native Turbo inside the resolved environment with a governed runtime key"));

const decodeUtf8 = (bytes: Uint8Array) =>
  Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => CacheCommandError.new("Environment text is not valid UTF-8.", cause),
  });
const readOptionalBytes = (root: string, target: string) =>
  readContainedFileBytesNoFollow(root, target, S.Natural.make(8 * 1024 * 1024)).pipe(
    Effect.map((read) => read.contents),
    CacheCommandError.mapError("Cannot read bounded dotenv file.")
  );
const readOptional = Effect.fn("Cache.readOptional")(function* (root: string, target: string) {
  const contents = yield* readOptionalBytes(root, target);
  return yield* O.match(contents, {
    onNone: () => Effect.succeedNone,
    onSome: (bytes) => decodeUtf8(bytes).pipe(Effect.asSome),
  });
}, CacheCommandError.mapError("Cannot read contained dotenv file."));

/**
 * Back up the checkout environment before configuring read-only access with a token reference.
 *
 * **Example** (Identify the setup operation)
 *
 * ```ts
 * import { configureCacheRemoteReads } from "@beep/repo-cli/commands/Cache"
 * console.assert(typeof configureCacheRemoteReads === "function")
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const configureCacheRemoteReads = Effect.fn("Cache.remoteReads")(
  function* (checkout: string, request: CacheRemoteReadsRequest) {
    const path = yield* Path.Path;
    const root = path.resolve(checkout);
    const fs = yield* FileSystem.FileSystem;
    const input = yield* S.decodeEffect(CacheRemoteReadsRequest)(request).pipe(
      Effect.mapError(() =>
        CacheCommandError.new(
          "Expected https TURBO_API, a single-line TURBO_TEAM, and an op://vault/item/[section/]field reference."
        )
      )
    );
    if (!(yield* fs.exists(path.join(root, "turbo.json"))))
      return yield* CacheCommandError.new("Not a beep checkout: turbo.json is missing.");
    const envFile = path.join(root, ".env");
    const readOptional5 = yield* readOptional(root, envFile);
    const original = O.getOrElse(readOptional5, () => "");
    let lines = Str.split(original, "\n");
    let reports: ReadonlyArray<string> = A.empty();
    const values: Readonly<Record<TurboCacheEnvName, string>> = {
      TURBO_API: input.api,
      TURBO_TOKEN: input.tokenRef,
      TURBO_TEAM: input.team,
      TURBO_CACHE: "local:rw,remote:r",
    };
    yield* Effect.forEach(
      TurboCacheEnvName.literals,
      Effect.fnUntraced(function* (name) {
        const pattern = new RegExp(`^[ \t]*(?:export[ \t]+)?${name}[ \t]*=[ \t]*(.*)$`, "u");
        if (A.length(A.filter(lines, (line) => Str.match(pattern)(line).pipe(O.isSome))) > 1)
          return yield* CacheCommandError.new(`duplicate ${name} assignments in .env; refusing to modify it`);
      }),
      { concurrency: 1 }
    );
    yield* Effect.forEach(
      TurboCacheEnvName.literals,
      (name) =>
        Effect.sync(() => {
          const pattern = new RegExp(`^[ \t]*(?:export[ \t]+)?${name}[ \t]*=[ \t]*(.*)$`, "u");
          const index = A.findFirstIndex(lines, (line) => Str.match(pattern)(line).pipe(O.isSome));
          const current = O.flatMap(index, (i) => A.get(lines, i)).pipe(
            O.flatMap(Str.match(pattern)),
            O.flatMap((match) => A.get(match, 1)),
            O.map(Str.trim),
            O.map(Str.replace(/^(["'])(.*)\1$/u, "$2")),
            O.map(Str.trim),
            O.getOrElse(() => "")
          );
          const replace = name === "TURBO_TOKEN" && input.replaceToken && current !== input.tokenRef;
          if (Str.isNonEmpty(current) && !replace) {
            reports = A.append(reports, `${name} already present in .env — leaving it unchanged`);
            return;
          }
          const assignment = `${name}=${values[name]}`;
          lines = O.match(index, {
            onNone: () => [...lines, assignment],
            onSome: (i) => A.map(lines, (line, at) => (at === i ? assignment : line)),
          });
          reports = A.append(
            reports,
            `${replace ? "replaced" : O.isSome(index) ? "repaired blank" : "wrote"} ${name}${name === "TURBO_TEAM" ? `=${input.team}` : ""}`
          );
        }),
      { concurrency: 1 }
    );
    const next = `${Str.replace(/\n*$/u, "")(A.join(lines, "\n"))}\n`;
    if (next !== original) {
      if (yield* fs.exists(envFile)) {
        const backup = yield* fs.makeTempFile({ directory: root, prefix: ".env.backup-" });
        yield* fs.chmod(backup, 0o600);
        yield* fs.writeFileString(backup, original);
        reports = A.append(reports, `backup: ${path.relative(root, backup)}`);
      }
      yield* writeContainedFileString(root, envFile, next);
      yield* fs.chmod(envFile, 0o600);
    }
    return [...reports, "Verify: bun run check --filter=@beep/types --dry=json"];
  },
  Effect.mapError((cause) =>
    S.is(CacheCommandError)(cause)
      ? cause
      : CacheCommandError.new("Cannot configure remote reads; no secret values are rendered.")
  )
);
const cacheRemoteReadsCommand = Command.make(
  "remote-reads",
  { checkout: Flag.String("checkout").pipe(Flag.withDefault(".")) },
  Effect.fn("Cache.remoteReadsCommand")(function* ({ checkout }) {
    const config = yield* Config.all({
      api: Config.String("TURBO_API"),
      team: Config.String("TURBO_TEAM"),
      tokenRef: Config.String("TURBO_TOKEN_REF"),
      replace: Config.String("TURBO_TOKEN_REPLACE").pipe(Config.withDefault("0")),
    }).pipe(
      Effect.mapError(() =>
        CacheCommandError.new("Set TURBO_API, TURBO_TEAM, and TURBO_TOKEN_REF without resolving the reference.")
      )
    );
    if (config.replace !== "0" && config.replace !== "1")
      return yield* CacheCommandError.new("TURBO_TOKEN_REPLACE must be 0 or 1");
    const input = yield* S.decodeEffect(CacheRemoteReadsRequest)({
      ...config,
      replaceToken: config.replace === "1",
    }).pipe(
      Effect.mapError(() =>
        CacheCommandError.new(
          "Expected https TURBO_API, a single-line TURBO_TEAM, and an op://vault/item/[section/]field reference."
        )
      )
    );
    const remoteReads10 = yield* configureCacheRemoteReads(checkout, input);
    yield* Console.log(A.join(remoteReads10, "\n"));
  }, renderCacheFailure)
).pipe(Command.withDescription("Back up and configure the reference-only workstation remote-read dotenv quad"));

const cacheCommandDefinition = Command.make("cache", {}, () =>
  Console.log("cache commands: remote-reads, execute, profile, r2")
).pipe(
  Command.withDescription("Turbo cache task execution, lint profile, remote-read and R2 operations"),
  Command.withSubcommands([cacheRemoteReadsCommand, cacheExecuteCommand, cacheProfileCommand, cacheR2Command])
);

/**
 * Turbo cache command group.
 *
 * **Example** (Reference the cache command)
 *
 * ```ts
 * import { cacheCommand } from "@beep/repo-cli/commands/Cache"
 *
 * console.log(cacheCommand)
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const cacheCommand = cacheCommandDefinition;
