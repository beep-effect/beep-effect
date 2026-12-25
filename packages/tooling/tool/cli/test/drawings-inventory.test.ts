import {
  decodeQaInventory,
  isRequiredSeverity,
  QaInventory,
  QaJudgeRef,
  requiredFindingCount,
} from "@beep/repo-cli/commands/Drawings";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as S from "effect/Schema";

const encodeInventory = S.encodeEffect(QaInventory);

const finding = (id: string, severity: "P0" | "P1" | "P2", path: string, eventIds: ReadonlyArray<number>) => ({
  evidence: [{ eventIds, kind: "sheet", path }],
  fix: "fix it",
  id,
  lens: "view-agreement",
  repro: "compare the front and side views",
  severity,
  title: `finding ${id}`,
});

const inventoryInput = (findings: ReadonlyArray<unknown>, requiredCount: number) => ({
  findings,
  judge: { effort: "high", model: "vision-judge" },
  requiredCount,
  round: 4,
  schemaVersion: "qa-inventory/v1",
  sessionRef: "session.json",
});

const expectRejected = Effect.fnUntraced(function* (input: unknown) {
  const exit = yield* Effect.exit(decodeQaInventory(input));
  exit.pipe(Exit.isFailure, assertTrue);
});

describe("Drawings.inventory.schemas", () => {
  it.effect("accepts an inventory whose requiredCount matches its P0 and P1 findings", () =>
    Effect.gen(function* () {
      const inventory = yield* decodeQaInventory(
        inventoryInput(
          [
            finding("R4-01", "P0", "frames/a.png", [2]),
            finding("R4-02", "P1", "frames/b.png", [3]),
            finding("R4-03", "P2", "frames/c.png", []),
          ],
          2
        )
      );
      expect(inventory.requiredCount).toBe(2);
      expect(A.length(inventory.findings)).toBe(3);
    })
  );

  it.effect("rejects an inventory whose verdict disagrees with its findings", () =>
    expectRejected(inventoryInput([finding("R4-01", "P0", "frames/a.png", [2])], 0))
  );

  it.effect("rejects a finding id that is not R<round>-<nn>", () =>
    expectRejected(inventoryInput([finding("R4-1", "P0", "frames/a.png", [2])], 1))
  );

  it.effect("rejects a negative event sequence number", () =>
    expectRejected(inventoryInput([finding("R4-01", "P0", "frames/a.png", [-1])], 1))
  );

  it.effect("rejects a round below one", () => expectRejected({ ...inventoryInput([], 0), round: 0 }));

  it("counts only P0 and P1 findings as required", () => {
    expect(requiredFindingCount([{ severity: "P0" }, { severity: "P1" }, { severity: "P2" }])).toBe(2);
  });

  it("classifies only P0 and P1 as required severities", () => {
    expect(isRequiredSeverity("P0")).toBe(true);
    expect(isRequiredSeverity("P1")).toBe(true);
    expect(isRequiredSeverity("P2")).toBe(false);
  });

  it.effect("round-trips an inventory through its encoded shape", () =>
    Effect.gen(function* () {
      const inventory = QaInventory.make({
        findings: [],
        judge: QaJudgeRef.make({ effort: "inherited", model: "vision-judge" }),
        requiredCount: 0,
        round: 1,
        schemaVersion: "qa-inventory/v1",
        sessionRef: "session.json",
      });
      const encoded = yield* encodeInventory(inventory);
      const decoded = yield* decodeQaInventory(encoded);
      expect(decoded.round).toBe(1);
      expect(A.length(decoded.findings)).toBe(0);
    })
  );

  it.effect("re-encodes a stored inventory with every optional field to the same document", () =>
    Effect.gen(function* () {
      const stored = inventoryInput(
        [
          {
            ...finding("R4-01", "P1", "sheets/fig-1.png", [2, 3]),
            evidence: [{ eventIds: [2, 3], frameRange: [10, 24], kind: "frame", path: "sheets/fig-1.png" }],
            lens: "drag-ghost",
            resolvedInRound: 5,
          },
        ],
        1
      );
      const decoded = yield* decodeQaInventory(stored);
      const encoded = yield* encodeInventory(decoded);
      expect(encoded).toEqual(stored);
    })
  );
});
