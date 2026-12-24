import {
  buildPortfolioIndexContent,
  buildPortfolioIndexReport,
  GoalCloseoutRecord,
  PortfolioIndexRow,
  parseGoalManifestText,
  readmeLifecycleToken,
  readmeMissionLine,
  renderGoalCloseoutRecord,
  renderPortfolioIndex,
  rewriteReadmeLifecycleToken,
} from "@beep/repo-cli/test/Goals";
import { describe, expect, it, layer } from "@effect/vitest";
import { assertNone, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { constant } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { NodeTestLayer, withTempWorkingDirectory, writeProjectFile } from "./support/CommandTest.ts";

const encodePrettyJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown, { space: 2 }));

const COMPLETION_GATE = {
  operator: "yeet",
  requiresPullRequest: true,
  requiresMergeable: true,
  statement: "Ship via yeet.",
  grandfathered: false,
};

describe("README helpers", () => {
  it("rewrites the Lifecycle line preserving backticks and trailing text", () => {
    const rewritten = rewriteReadmeLifecycleToken("## Status\n\nLifecycle: `active` (see manifest)\n", "paused");
    expect(O.getOrNull(rewritten)).toBe("## Status\n\nLifecycle: `paused` (see manifest)\n");

    const bare = rewriteReadmeLifecycleToken("Lifecycle: active\n", "reference");
    expect(O.getOrNull(bare)).toBe("Lifecycle: reference\n");
  });

  it("refuses READMEs without a recognizable Lifecycle line", () => {
    rewriteReadmeLifecycleToken("## Status\n\nActive\n", "paused").pipe(assertNone);
    readmeLifecycleToken("## Status\n\nActive\n").pipe(assertNone);
  });

  it("extracts a one-line mission only when cleanly extractable", () => {
    const readme = "# T\n\n## Mission\n\nLine one\nline two.\n\nSecond paragraph.\n\n## Next\n";
    expect(O.getOrNull(readmeMissionLine(readme))).toBe("Line one line two.");
    const long = `# T\n\n## Mission\n\n${Str.repeat(301)("x")}\n`;
    readmeMissionLine(long).pipe(assertNone);
    readmeMissionLine("# T\n\n## Overview\n\nNo mission.\n").pipe(assertNone);
  });

  it("reads the mission paragraph as a CommonMark block", () => {
    expect(O.getOrNull(readmeMissionLine("# T\n\n## Mission ##\n\nShip it.\n"))).toBe("Ship it.");
    expect(
      O.getOrNull(readmeMissionLine("# T\n\n## Mission\n\nAgents ask the attorney:\n- a question;\n- an answer.\n"))
    ).toBe("Agents ask the attorney:");
    readmeMissionLine("# <Goal Title>\n\n## Mission\n\n<One or two sentences about the outcome.>\n").pipe(assertNone);
    readmeMissionLine("# T\n\n## Mission\n\n- a list is not a mission line\n").pipe(assertNone);
  });
});

describe("renderPortfolioIndex", () => {
  const rows: ReadonlyArray<PortfolioIndexRow> = [
    PortfolioIndexRow.make({
      slug: "zeta",
      title: "Zeta | Pipes",
      status: "active",
      phasesComplete: 1,
      phasesTotal: 3,
      updated: "2026-07-01",
      mission: "Do the | thing",
    }),
    PortfolioIndexRow.make({
      slug: "alpha",
      title: "Alpha",
      status: "active",
      phasesComplete: 0,
      phasesTotal: 0,
    }),
    PortfolioIndexRow.make({
      slug: "beta",
      title: "Beta",
      status: "completed-retained",
      phasesComplete: 2,
      phasesTotal: 2,
      closeout: renderGoalCloseoutRecord(
        GoalCloseoutRecord.make({ status: "completed-retained", finalPullRequest: 2320 })
      ),
    }),
    PortfolioIndexRow.make({
      slug: "omega",
      title: "Omega",
      status: "reference",
      phasesComplete: 2,
      phasesTotal: 2,
    }),
  ];

  it("renders deterministically with slug-sorted rows and canonical group order", () => {
    const first = renderPortfolioIndex(rows, ["broken"]);
    const second = renderPortfolioIndex([...rows].reverse(), ["broken"]);
    expect(first).toBe(second);

    const activeIndex = O.getOrElse(Str.indexOf("## Active (2)")(first), constant(-1));
    const referenceIndex = O.getOrElse(Str.indexOf("## Reference (1)")(first), constant(-1));
    const invalidIndex = O.getOrElse(Str.indexOf("## Invalid or missing manifests (1)")(first), constant(-1));
    expect(activeIndex).toBeGreaterThan(-1);
    expect(referenceIndex).toBeGreaterThan(activeIndex);
    expect(invalidIndex).toBeGreaterThan(referenceIndex);
    expect(O.getOrElse(Str.indexOf("[alpha]")(first), constant(-1))).toBeLessThan(
      O.getOrElse(Str.indexOf("[zeta]")(first), constant(-1))
    );
    expect(first).toContain("5 packets: 2 active · 0 paused · 1 completed-retained · 0 superseded · 1 reference.");
    expect(first).toContain("Zeta \\| Pipes");
    expect(first).toContain("Do the \\| thing");
  });

  it("renders a committed closeout record from the manifest alone, under the committed status group", () => {
    const content = renderPortfolioIndex(rows, []);
    expect(content).toContain("| Packet | Title | Phases | Updated | Closeout | Mission |");
    expect(content).toContain("| [beta](./beta/README.md) | Beta | 2/2 | — | completed-retained via #2320 | — |");
    expect(content).toContain("| [alpha](./alpha/README.md) | Alpha | — | — | — | — |");
    expect(content).toContain(
      "| [zeta](./zeta/README.md) | Zeta \\| Pipes | 1/3 | 2026-07-01 | — | Do the \\| thing |"
    );
    expect(content).toContain("## Active (2)");
    expect(content).toContain("## Completed (retained) (1)");
  });
});

layer(NodeTestLayer, { timeout: "30 seconds" })("goals index closeout column", (it) => {
  it.effect(
    "reads only the committed closeout record; a legacy proposedCloseout key renders nothing and moves nothing",
    () =>
      Effect.gen(function* () {
        const { report, content } = yield* withTempWorkingDirectory(
          Effect.gen(function* () {
            yield* writeProjectFile("bun.lock", "");
            yield* writeProjectFile(
              "goals/legacy/ops/manifest.json",
              `${yield* encodePrettyJson({
                initiative: { id: "legacy", title: "Legacy", status: "active" },
                completionGate: COMPLETION_GATE,
                proposedCloseout: { status: "completed-retained", finalPullRequest: 2320 },
              })}\n`
            );
            yield* writeProjectFile(
              "goals/closed/ops/manifest.json",
              `${yield* encodePrettyJson({
                initiative: { id: "closed", title: "Closed", status: "completed-retained" },
                completionGate: COMPLETION_GATE,
                closeout: { status: "completed-retained", finalPullRequest: 2321 },
              })}\n`
            );
            return { report: yield* buildPortfolioIndexReport(), content: yield* buildPortfolioIndexContent() };
          })
        );

        deepStrictEqual(report.invalid, []);
        deepStrictEqual(
          A.map(report.packets, (row) => [row.slug, row.status, O.fromUndefinedOr(row.closeout)] as const),
          [
            ["closed", "completed-retained", O.some("completed-retained via #2321")],
            ["legacy", "active", O.none()],
          ]
        );
        expect(content).toContain(
          "| [closed](./closed/README.md) | Closed | — | — | completed-retained via #2321 | — |"
        );
        expect(content).toContain("| [legacy](./legacy/README.md) | Legacy | — | — | — | — |");
        expect(content).toContain("## Active (1)");
        expect(content).not.toContain("proposed completed-retained");
      })
  );
});

describe("parseGoalManifestText", () => {
  it("accepts JSON objects and rejects non-object or broken JSON", () => {
    parseGoalManifestText('{ "a": 1 }').pipe(O.isSome, assertTrue);
    parseGoalManifestText("[1, 2]").pipe(assertNone);
    parseGoalManifestText("not json").pipe(assertNone);
  });
});
