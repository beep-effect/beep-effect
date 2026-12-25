/**
 * The account-headroom snapshot: the last accounts report, staged on disk so
 * the next reader starts from it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Logger from "effect/Logger";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { writePrivateFile } from "../../internal/state/PrivateFile.ts";
import { resolveWorkstationStateDir } from "../../internal/state/WorkstationState.ts";
import { AccountGroup, AccountsStatusReport, AccountsStatusReportJson } from "./Accounts.schemas.ts";
import { refreshClaudeDetails, reportAfter } from "./AccountsUsage.service.ts";

/**
 * The file the accounts report is staged in, under the Palantiri state
 * directory.
 *
 * **Example** (Read the snapshot name)
 *
 * ```ts
 * import { SNAPSHOT_FILE } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(SNAPSHOT_FILE) // "account-headroom.json"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SNAPSHOT_FILE = "account-headroom.json";

/**
 * Resolve the Palantiri state directory: `BEEP_PALANTIRI_STATE_ROOT`, else
 * `$XDG_STATE_HOME/beep/palantiri`, else `$HOME/.local/state/beep/palantiri`.
 *
 * **Example** (Build the lookup effect)
 *
 * ```ts
 * import { palantiriStateDir } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(palantiriStateDir)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const palantiriStateDir = resolveWorkstationStateDir({
  override: "BEEP_PALANTIRI_STATE_ROOT",
  store: "palantiri",
});

const decodeLegacySnapshot = S.decodeUnknownOption(
  S.fromJsonString(
    S.Struct({
      schemaVersion: S.tag("accounts-status/v2"),
      generatedAt: S.DateTimeUtcFromString,
      groups: S.Array(AccountGroup),
    })
  )
);
const decodeStoredSnapshot = (text: string) =>
  AccountsStatusReportJson.decodeOption(text).pipe(
    O.orElse(() =>
      decodeLegacySnapshot(text).pipe(
        O.map(({ generatedAt, groups }) => AccountsStatusReport.make({ generatedAt, groups }))
      )
    )
  );

/**
 * Read the accounts report staged in one file, with the Claude details that
 * expired since then taken out. A missing or undecodable file is `None`.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readAccountSnapshot } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readAccountSnapshot("/state/palantiri/account-headroom.json"))) // true
 * ```
 *
 * @param file - Absolute path of the staged JSON report.
 * @returns The staged report, if one decodes.
 * @category utilities
 * @since 0.0.0
 */
export const readAccountSnapshot = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const stored = yield* fs.readFileString(file).pipe(Effect.map(decodeStoredSnapshot), Effect.orElseSucceed(O.none));
  const now = yield* DateTime.now;
  return O.map(stored, refreshClaudeDetails(now));
});

/**
 * Read the staged accounts report, if one decodes.
 *
 * **Details**
 *
 * A fresh accounts screen or `accounts status` starts from this report, so an
 * account whose poll fails at once still shows its last good reading, and an
 * account inside its provider's poll floor is not asked again. An unreadable
 * snapshot or state directory is `None`.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readAccountHeadroomSnapshot } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readAccountHeadroomSnapshot)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const readAccountHeadroomSnapshot = Effect.gen(function* () {
  const path = yield* Path.Path;
  const dir = yield* palantiriStateDir;
  return yield* readAccountSnapshot(path.join(dir, SNAPSHOT_FILE));
}).pipe(Effect.orElseSucceed(O.none<AccountsStatusReport>));

/**
 * Stage a completed accounts report without changing its displayed result.
 * Failed rows retain their previous successful reading and original timestamp;
 * rejected logins remain definitive. Publication is private, atomic and best-effort.
 *
 * **Details**
 *
 * Another process may have staged a newer report than the one this report was made
 * after, so the poll is merged again over the stored snapshot. When that one began to
 * read its files after this report did, it stays as it is; see `reportAfter`. A snapshot
 * stamped later than now was stored before the clock was set back. Its times prove
 * nothing then, so this report counts as the newer one.
 *
 * **Example** (Build a staging effect)
 *
 * ```ts
 * import { AccountsStatusReport, stageAccountHeadroomReport } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 * import * as Effect from "effect/Effect"
 *
 * const report = AccountsStatusReport.make({ generatedAt: DateTime.makeUnsafe(0), groups: [] })
 * console.log(Effect.isEffect(stageAccountHeadroomReport(report))) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const stageAccountHeadroomReport = Effect.fn("Palantiri.stageAccountHeadroomReport")(
  function* (report: AccountsStatusReport) {
    const path = yield* Path.Path;
    const dir = yield* palantiriStateDir;
    const file = path.join(dir, SNAPSHOT_FILE);
    const previous = yield* readAccountSnapshot(file);
    const now = yield* DateTime.now;
    const retained = O.match(previous, {
      onNone: () => report,
      onSome: (stored) =>
        reportAfter(
          report,
          DateTime.isGreaterThan(stored.generatedAt, now)
            ? AccountsStatusReport.make({ ...stored, readAt: report.readAt ?? report.generatedAt })
            : stored
        ),
    });
    yield* AccountsStatusReportJson.encode(retained).pipe(Effect.flatMap((text) => writePrivateFile(file, text)));
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("[palantiri] could not write the account-headroom snapshot", cause).pipe(
      Effect.provideService(Logger.LogToStderr, true)
    )
  )
);
