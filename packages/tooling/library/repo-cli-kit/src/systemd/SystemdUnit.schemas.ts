/**
 * Bun candidates for systemd user units.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliKitId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";

const $I = $RepoCliKitId.create("systemd/SystemdUnit.schemas");

/**
 * Home-relative Bun executables a unit installer probes, in preference order.
 *
 * **Details**
 *
 * The mise shim comes first because it follows the repo's pinned Bun across
 * upgrades; a standalone `$HOME/.bun` install is the fallback. The installer's
 * own executable is used only when neither is executable and is not a member
 * here: it names one version's binary, which a later prune removes while the
 * unit still points at it.
 *
 * **Example** (Inspect probe order)
 *
 * ```ts
 * import { SystemdBunCandidate } from "@beep/repo-cli-kit/systemd/SystemdUnit.schemas"
 *
 * console.log(SystemdBunCandidate.literals) // [".local/share/mise/shims/bun", ".bun/bin/bun"]
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const SystemdBunCandidate = LiteralKit([".local/share/mise/shims/bun", ".bun/bin/bun"]).pipe(
  $I.annoteSchema("SystemdBunCandidate", {
    description: "Home-relative Bun executables probed for a systemd user unit, in preference order.",
  })
);

/**
 * A home-relative Bun executable a unit installer may choose.
 *
 * @category type-level
 * @since 0.0.0
 */
export type SystemdBunCandidate = typeof SystemdBunCandidate.Type;
