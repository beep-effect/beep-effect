import { renderTruncatedLines } from "@beep/repo-cli/test/Artifacts";
import { diffMembership, enforceRatchet } from "@beep/repo-cli/test/Ratchet";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";

const stringEquivalence = (left: string, right: string): boolean => left === right;

class RatchetTestError extends S.TaggedError<RatchetTestError, { readonly brand: unique symbol }>()(
  "RatchetTestError",
  { message: S.String }
) {}

describe("internal/ratchet/RatchetDiff diffMembership", () => {
  it("classifies introduced and resolved findings against the baseline", () => {
    const diff = diffMembership({
      current: ["a", "c"],
      baseline: ["a", "b"],
      equivalence: stringEquivalence,
      order: Order.String,
    });

    expect(diff.introduced).toEqual(["c"]);
    expect(diff.resolved).toEqual(["b"]);
    expect(diff.currentCount).toBe(2);
    expect(diff.baselineCount).toBe(2);
  });

  it("re-sorts both directions by the supplied order regardless of input order", () => {
    const diff = diffMembership({
      current: ["z", "m", "a"],
      baseline: [],
      equivalence: stringEquivalence,
      order: Order.String,
    });

    expect(diff.introduced).toEqual(["a", "m", "z"]);
    expect(diff.resolved).toEqual([]);
  });

  it("reports no regression when current is a subset of the baseline", () => {
    const diff = diffMembership({
      current: ["a"],
      baseline: ["a", "b"],
      equivalence: stringEquivalence,
      order: Order.String,
    });

    expect(diff.introduced).toEqual([]);
    expect(diff.resolved).toEqual(["b"]);
  });
});

describe("internal/ratchet/RatchetLifecycle enforceRatchet", () => {
  it.effect(
    "fails with the first present regression's error",
    Effect.fnUntraced(function* () {
      const error = RatchetTestError.make({ message: "baseline grew" });
      const exit = yield* Effect.exit(
        enforceRatchet({
          regressions: [
            { present: false, lines: ["skipped"], error: RatchetTestError.make({ message: "not this one" }) },
            { present: true, lines: ["[demo] regression: 1 finding(s)"], error },
          ],
          okLine: "[demo] ok",
          tighten: O.none(),
        })
      );

      assertTrue(exit._tag === "Failure");
      if (Exit.isFailure(exit)) {
        expect(exit.cause.toString()).toContain("baseline grew");
      }
    })
  );

  it.effect(
    "succeeds and emits the ok line when no regression is present",
    Effect.fnUntraced(function* () {
      const logLines1 = yield* TestConsole.logLines;
      const logged = A.length(logLines1);
      const exit = yield* Effect.exit(
        enforceRatchet({
          regressions: [{ present: false, lines: ["skipped"], error: RatchetTestError.make({ message: "unused" }) }],
          okLine: "[demo] ok: current=0 baseline=0 introduced=0",
          tighten: O.some(["[demo] tighten-baseline: 1 finding(s) are no longer present"]),
        })
      );

      exit.pipe(Exit.isSuccess, assertTrue);
      const logLines2 = yield* TestConsole.logLines;
      expect(A.drop(logLines2, logged)).toEqual([
        "[demo] ok: current=0 baseline=0 introduced=0",
        "[demo] tighten-baseline: 1 finding(s) are no longer present",
      ]);
    })
  );
});

describe("artifacts/ArtifactIo renderTruncatedLines", () => {
  it("renders every item when within the limit", () => {
    const lines = renderTruncatedLines({
      items: ["a", "b"],
      render: (item: string) => `  - ${item}`,
      limit: 5,
    });

    expect(lines).toEqual(["  - a", "  - b"]);
  });

  it("appends a single '... N more' line when the list overflows", () => {
    const lines = renderTruncatedLines({
      items: ["a", "b", "c", "d"],
      render: (item: string) => `  - ${item}`,
      limit: 2,
    });

    expect(lines).toEqual(["  - a", "  - b", "  - ... 2 more"]);
  });
});
