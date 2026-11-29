import { releaseRetiredSemanticChunk } from "@beep/repo-cli/test/Lint";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";

describe("schema-first semantic chunk release", () => {
  it.effect("forces a full collection then a heap shrink through the runtime heap", () =>
    Effect.gen(function* () {
      const calls = A.empty<string>();
      yield* releaseRetiredSemanticChunk(
        O.some({
          gc: (force?: boolean) => void A.appendInPlace(calls, `gc:${force}`),
          shrink: () => void A.appendInPlace(calls, "shrink"),
        })
      );
      deepStrictEqual(calls, ["gc:true", "shrink"]);
    })
  );

  it.effect("only yields a macrotask when the runtime exposes no heap", () => releaseRetiredSemanticChunk(O.none()));
});
