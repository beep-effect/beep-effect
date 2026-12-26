import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { BaseSequencer } from "vitest/node";
import { divideTestFiles } from "./src/commands/Ci/CiLptAssign.ts";
import type { TestSpecification } from "vitest/node";

/**
 * Build the Vitest sequencer that divides the collected test files over `--shard=<index>/<count>`.
 *
 * **Details**
 *
 * Each shard job divides on its own the files Vitest collected in it. Jobs of one run collect the
 * same files from the same commit and read the same saved timings, so they agree on the division
 * and every collected file runs in exactly one of them. A file without a saved timing is divided
 * like the others. Within a shard each project starts its untimed files first and then its longest
 * ones, so no long file starts last and runs alone. Without `--shard` Vitest's own order applies.
 *
 * **Example** (Install the sequencer)
 *
 * ```ts
 * import { makeTimedSequencer } from "./vitest.sequencer.ts"
 * import timings from "./vitest.timings.json" with { type: "json" }
 * const sequencer = makeTimedSequencer(timings.fileMilliseconds)
 * ```
 */
// decision: ci-divides-cli-tests-by-saved-timings
export const makeTimedSequencer = (fileMilliseconds: Readonly<Record<string, number>>): typeof BaseSequencer =>
  class TimedSequencer extends BaseSequencer {
    private relativeFile(file: TestSpecification): string {
      return Str.replace(`${this.ctx.config.root}/`, "")(file.moduleId);
    }

    override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
      const shard = this.ctx.config.shard;
      if (shard === undefined) return super.shard(files);
      const shards = divideTestFiles({
        fileMilliseconds,
        files: A.map(files, (value) => {
          const file = this.relativeFile(value);
          return { file, key: `${file} ${value.project.name}`, value };
        }),
        shardCount: shard.count,
      });
      return Effect.runPromise(
        Effect.succeed(
          O.match(A.get(shards, shard.index - 1), {
            onNone: A.empty<TestSpecification>,
            onSome: ({ items }) => A.copy(items),
          })
        )
      );
    }

    override sort(files: TestSpecification[]): Promise<TestSpecification[]> {
      if (this.ctx.config.shard === undefined) return super.sort(files);
      const untimedThenLongestFirst = Order.mapInput(Order.flip(Order.Number), (file: TestSpecification) =>
        O.getOrElse(R.get(fileMilliseconds, this.relativeFile(file)), () => Number.POSITIVE_INFINITY)
      );
      return Effect.promise(() => super.sort(files)).pipe(
        Effect.map((sorted) =>
          A.isReadonlyArrayNonEmpty(sorted)
            ? A.flatMap(
                A.groupWith(sorted, (left, right) => left.project.name === right.project.name),
                A.sort(untimedThenLongestFirst)
              )
            : sorted
        ),
        Effect.runPromise
      );
    }
  };
