import {
  EFFECT_NEED_TITLES,
  EffectModuleEntry,
  EffectModuleExclusion,
  EffectModuleIndex,
  EffectNeed,
  needSliceFile,
  renderEffectModuleIndexFiles,
  tableCell,
} from "@beep/repo-cli/commands/EffectIdioms";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as SemVer from "effect/SemVer";
import type { IdiomIndexFile } from "@beep/repo-cli/commands/IdiomIndex";

const VERSION = SemVer.make({ major: 4, minor: 1, patch: 7 });

const entry = (
  specifier: string,
  needs: A.NonEmptyReadonlyArray<EffectNeed>,
  summary: O.Option<string>,
  overlay: O.Option<string> = O.none()
) => EffectModuleEntry.make({ specifier, packageName: "effect", version: VERSION, summary, needs, overlay });

const fileNamed = (files: ReadonlyArray<IdiomIndexFile>, name: string): IdiomIndexFile =>
  O.getOrThrow(A.findFirst(files, (file) => file.file === name));

describe("effect module index rendering", () => {
  it("escapes table cells and names slice files", () => {
    expect(tableCell("A | B\n  C")).toBe("A \\| B C");
    expect(needSliceFile("files-processes")).toBe("files-processes.md");
    expect(EFFECT_NEED_TITLES.storage).toBe("storage (sql, persistence, eventlog)");
  });

  it("renders one slice per need, then a README listing the slices and the exclusions", () => {
    const files = renderEffectModuleIndexFiles(
      EffectModuleIndex.make({
        effectVersion: VERSION,
        modules: [
          entry("effect/Schedule", ["time", "resilience"], O.some("Describes policies.")),
          entry("effect/SemVer", ["text"], O.none(), O.some("@beep/semver")),
        ],
        excluded: [EffectModuleExclusion.make({ specifier: "effect/HKT", reason: "Type | level." })],
      })
    );
    expect(A.map(files, (file) => file.file)).toEqual([...A.map(EffectNeed.literals, needSliceFile), "README.md"]);
    expect(fileNamed(files, "time.md").content).toBe(
      A.join(
        [
          "# Effect module index: time & scheduling",
          "",
          "Generated from effect 4.1.7 by `bun run beep effect-idioms index --write`. Do not edit by hand.",
          "",
          "| Module | Summary | Repo home |",
          "| --- | --- | --- |",
          "| `effect/Schedule` | Describes policies. |  |",
          "",
        ],
        "\n"
      )
    );
    expect(fileNamed(files, "text.md").content).toContain(
      "| `effect/SemVer` | (no summary shipped) | `@beep/semver` |"
    );
    const empty = fileNamed(files, "ai.md");
    expect([empty.entries, empty.content]).toEqual([
      0,
      "# Effect module index: AI\n\nGenerated from effect 4.1.7 by `bun run beep effect-idioms index --write`. Do not edit by hand.\n\nNo installed module answers this need.\n",
    ]);
    const readme = fileNamed(files, "README.md").content;
    expect(readme).toContain("| time & scheduling | [time.md](time.md) | 1 |");
    expect(readme).toContain("| CLI | [cli.md](cli.md) | 0 |");
    expect(readme).toContain(
      "## Excluded modules\n\n| Module | Reason |\n| --- | --- |\n| `effect/HKT` | Type \\| level. |\n"
    );
  });

  it("states that nothing is excluded when the exclusion list is empty", () => {
    const files = renderEffectModuleIndexFiles(
      EffectModuleIndex.make({ effectVersion: VERSION, modules: [], excluded: [] })
    );
    expect(fileNamed(files, "README.md").content).toContain(
      "## Excluded modules\n\nNo installed module is excluded.\n"
    );
  });
});
