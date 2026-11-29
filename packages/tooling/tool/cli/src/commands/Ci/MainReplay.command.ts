/**
 * `bun run beep ci main-replay`: the merge-timestamp replay of one captured
 * certainty corpus.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, O, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as S from "effect/Schema";
import { CiCommandError } from "./Ci.errors.ts";
import { fleetPoolCapsProjection } from "./FleetPoolCaps.generated.ts";
import { CiMainReplayReport, CiMainReplayRequest } from "./MainReplay.schemas.ts";
import { CiMainReplayCorpusSource, CiMainReplayCorpusSourceLive } from "./MainReplay.service.ts";
import { buildCiMainReplayReport, renderCiMainReplayMarkdown } from "./MainReplay.ts";

/**
 * The documented GitHub-hosted concurrent-job ceiling the policy projection
 * runs at.
 *
 * **Example** (Print the ceiling)
 *
 * ```ts
 * import { CI_MAIN_REPLAY_HOSTED_CEILING } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_MAIN_REPLAY_HOSTED_CEILING) // 60
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_MAIN_REPLAY_HOSTED_CEILING = 60;

const [heavyPool, overflowPool]: readonly [
  { readonly pool: "heavy"; readonly primary: number },
  { readonly pool: "overflow"; readonly primary: number },
] = fleetPoolCapsProjection.pools;

const decodeRequest = S.decodeUnknownEffect(CiMainReplayRequest);
const encodeReport = S.encodeEffect(S.fromJsonString(CiMainReplayReport, { space: 2 }));

const numberList = (flag: string, value: string): Effect.Effect<ReadonlyArray<number>, CiCommandError> => {
  const values = A.map(A.filter(A.map(Str.split(value, ","), Str.trim), Str.isNonEmpty), (entry) => Number(entry));
  return A.every(values, Number.isFinite)
    ? Effect.succeed(values)
    : Effect.fail(
        CiCommandError.make({ message: `--${flag} must be a comma-separated list of numbers; received ${value}.` })
      );
};

/**
 * `beep ci main-replay --corpus <file>`.
 *
 * **Details**
 *
 * Reads a corpus `beep ci certainty --write-corpus` saved, never GitHub.
 * The calibration grid is every pair of `--calibration-heavy-slots` and
 * `--calibration-boot-minutes`; the policy projection runs at
 * `--hosted-slots` (default the documented 60) and `--heavy-slots` (default
 * the heavy pool's primary cap in `fleetPoolCapsProjection`). Prints the
 * Markdown report, or the JSON report with `--json`; `--out` also writes the
 * Markdown to a file. The report carries no per-run rows.
 *
 * **Example** (Reference the command)
 *
 * ```ts
 * import { ciMainReplayCommand } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof ciMainReplayCommand)
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciMainReplayCommand = Command.make(
  "main-replay",
  {
    bootMinutes: Flag.String("calibration-boot-minutes").pipe(
      Flag.withDefault("2,4,6,7,8,10,12"),
      Flag.withDescription("Heavy VM boot minutes the calibration tries, comma-separated")
    ),
    corpus: Flag.String("corpus").pipe(
      Flag.withDescription("Certainty corpus JSON written by `beep ci certainty --write-corpus`")
    ),
    heavySlotCandidates: Flag.String("calibration-heavy-slots").pipe(
      Flag.withDefault("3,4,5,6,7,8,10,12,14"),
      Flag.withDescription("Effective heavy slot counts the calibration tries, comma-separated")
    ),
    heavySlots: Flag.Int("heavy-slots").pipe(
      Flag.withDefault(heavyPool.primary),
      Flag.withDescription("Heavy pool cap of the policy projection")
    ),
    hostedSlots: Flag.Int("hosted-slots").pipe(
      Flag.withDefault(CI_MAIN_REPLAY_HOSTED_CEILING),
      Flag.withDescription("Hosted concurrent-job ceiling of the calibration and the policy projection")
    ),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Print the report as JSON")),
    out: Flag.String("out").pipe(Flag.optional, Flag.withDescription("Also write the Markdown report to this path")),
    overflowSlots: Flag.Int("overflow-slots").pipe(
      Flag.withDefault(overflowPool.primary),
      Flag.withDescription("Shard overflow pool cap")
    ),
  },
  Effect.fnUntraced(function* ({
    bootMinutes,
    corpus,
    heavySlotCandidates,
    heavySlots,
    hostedSlots,
    json,
    out,
    overflowSlots,
  }) {
    const request = yield* decodeRequest({
      bootMinutes: yield* numberList("calibration-boot-minutes", bootMinutes),
      heavySlotCandidates: yield* numberList("calibration-heavy-slots", heavySlotCandidates),
      hostedSlots,
      overflowSlots,
      policyHeavySlots: heavySlots,
    }).pipe(CiCommandError.mapError("Invalid main-replay capacities."));
    const source = yield* CiMainReplayCorpusSource;
    const captured = yield* source.load(corpus);
    const report = yield* buildCiMainReplayReport(captured, request);
    const markdown = renderCiMainReplayMarkdown(report);
    if (O.isSome(out)) {
      const fs = yield* FileSystem.FileSystem;
      yield* fs
        .writeFileString(out.value, `${markdown}\n`)
        .pipe(CiCommandError.mapError(`Failed to write ${out.value}.`));
    }
    yield* Console.log(
      json ? yield* encodeReport(report).pipe(CiCommandError.mapError("Failed to encode the replay report.")) : markdown
    );
  })
).pipe(
  Command.provide(CiMainReplayCorpusSourceLive),
  Command.withDescription("Replay main merge timestamps against the hosted ceiling and the heavy pool")
);
