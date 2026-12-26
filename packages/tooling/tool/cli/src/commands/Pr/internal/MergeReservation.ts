/**
 * The workstation's merge reservations, asked before a merge call.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeOS from "node:os";
import { Run } from "@beep/commands/Run";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import { PrError } from "../Pr.errors.ts";

const held = () =>
  PrError.make({
    message:
      "Merge reservation held: cannot validate the reservation owner and exact-head proof. Check the workstation reservation helper and owner evidence.",
  });

const mayMerge = Effect.fnUntraced(function* (prNumber: number, sha: string) {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* Effect.try({ try: () => NodeOS.userInfo().homedir, catch: held });
  const active = yield* fs.exists(`${home}/.local/state/beep/merge-reservations/active`);
  if (!active) return true;
  const code = yield* Run.exitCode(
    ChildProcess.make("python3", [
      `${home}/.cache/beep/orchestrator/bin/merge-reservations.py`,
      "check",
      "--repo",
      "beep-effect/beep-effect",
      "--pr",
      `${prNumber}`,
      "--head",
      sha,
    ]),
    { timeout: "10 seconds" }
  );
  return code === 0;
});

/**
 * Refuses a merge that another session of this workstation has reserved.
 *
 * **Details**
 *
 * A host without the file `merge-reservations/active` has no reservations, and every
 * merge goes on. On a host that has it, the helper script must answer 0 for the pull
 * request and the commit. A helper that is missing, fails or hangs refuses the merge.
 *
 * **Example** (Reference the check)
 *
 * ```ts import.meta.vitest name="Reference the check"
 * import { requireMergeReservation } from "@beep/repo-cli/commands/Pr/internal/MergeReservation"
 *
 * typeof requireMergeReservation // => "function"
 * ```
 *
 * @param prNumber - The number of the pull request.
 * @param sha - The commit to merge.
 * @returns Nothing when the merge may go on.
 * @category services
 * @since 0.0.0
 */
export const requireMergeReservation = Effect.fn("Pr.requireMergeReservation")(function* (
  prNumber: number,
  sha: string
) {
  const free = yield* mayMerge(prNumber, sha).pipe(Effect.orElseSucceed(() => false));
  if (!free) {
    return yield* held();
  }
});
