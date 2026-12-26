/**
 * Whether the `Heavy / *` lanes run for a pull request.
 *
 * **Details**
 *
 * `check.yml` decides this in the condition of its `heavy` job. The monitor
 * loops decide it here with the same rule, so that a loop does not wait for
 * checks GitHub never starts.
 *
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { BoolKeyDefaultFalse } from "@beep/schema/SchemaUtils/withKeyDefaults";
import * as A from "effect/Array";
import * as S from "effect/Schema";
import { isHeavyDocsOnlyPath } from "./CiOperational.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/HeavyAdmission");

/**
 * What the heavy lanes do on a pull request head.
 *
 * **Details**
 *
 * `run`: the lanes run. `skip-satisfied`: a change to documentation only, where
 * every lane is skipped and still reports its check. `hold`: a draft or a pull
 * request from a fork, where no `Heavy / *` check exists and the ruleset blocks
 * the merge.
 *
 * **Example** (Check a verdict)
 *
 * ```ts
 * import { HeavyAdmissionVerdict } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(HeavyAdmissionVerdict.is.hold("hold")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const HeavyAdmissionVerdict = LiteralKit(["run", "skip-satisfied", "hold"]).pipe(
  $I.annoteSchema("HeavyAdmissionVerdict", {
    title: "Heavy Admission Verdict",
    description: "Whether the heavy lanes run, report without work, or do not exist on a pull request head.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type HeavyAdmissionVerdict = typeof HeavyAdmissionVerdict.Type;

/**
 * **Example** (A ready pull request)
 *
 * ```ts
 * import { HeavyAdmissionEvent } from "@beep/repo-cli/commands/Ci"
 *
 * const event = HeavyAdmissionEvent.make({ changedPaths: ["packages/a/src/index.ts"] })
 * console.log(event.draft) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HeavyAdmissionEvent extends S.Opaque<HeavyAdmissionEvent, { readonly brand: unique symbol }>()(
  S.Struct({
    fork: BoolKeyDefaultFalse,
    draft: BoolKeyDefaultFalse,
    changedPaths: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("HeavyAdmissionEvent", {
      description:
        "The facts about a pull request that decide its heavy lanes: from a fork, a draft, and the paths it changes.",
    })
  )
) {}

/**
 * **Example** (Construct a held admission)
 *
 * ```ts
 * import { HeavyAdmission } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(HeavyAdmission.make({ verdict: "hold", docsOnly: false }).verdict) // "hold"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HeavyAdmission extends S.Opaque<HeavyAdmission, { readonly brand: unique symbol }>()(
  S.Struct({ verdict: HeavyAdmissionVerdict, docsOnly: S.Boolean }).pipe(
    $I.annoteSchema("HeavyAdmission", {
      description: "What the heavy lanes do on a pull request head, and whether the change is documentation only.",
    })
  )
) {}

/**
 * Decide what the heavy lanes do for one pull request.
 *
 * **Details**
 *
 * A draft and a pull request from a fork are held, whatever they change. An
 * empty diff is not a change to documentation only.
 *
 * **Example** (The three verdicts)
 *
 * ```ts
 * import { decideHeavyAdmission, HeavyAdmissionEvent } from "@beep/repo-cli/commands/Ci"
 *
 * const code = ["packages/a/src/index.ts"]
 * const docs = ["docs/runbooks/ci.md", "goals/x/PLAN.md"]
 * console.log(decideHeavyAdmission(HeavyAdmissionEvent.make({ changedPaths: code })).verdict) // "run"
 * console.log(decideHeavyAdmission(HeavyAdmissionEvent.make({ changedPaths: docs })).verdict) // "skip-satisfied"
 * console.log(decideHeavyAdmission(HeavyAdmissionEvent.make({ changedPaths: code, draft: true })).verdict) // "hold"
 * ```
 *
 * @param event - The facts about the pull request.
 * @returns The verdict and the documentation-only flag.
 * @category utilities
 * @since 0.0.0
 */
export const decideHeavyAdmission = (event: HeavyAdmissionEvent): HeavyAdmission => {
  const docsOnly = A.isReadonlyArrayNonEmpty(event.changedPaths) && A.every(event.changedPaths, isHeavyDocsOnlyPath);
  return HeavyAdmission.make({
    verdict: event.draft || event.fork ? "hold" : docsOnly ? "skip-satisfied" : "run",
    docsOnly,
  });
};
