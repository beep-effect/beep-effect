import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import {
  COMMITLINT_MAX_LINE_LENGTH,
  CommitlintRun,
  classifyCommitlintRun,
  lintSquashCommitMessage,
  renderSquashCommitlintVerdict,
  SQUASH_COMMIT_SUBJECT_MAX_LENGTH,
  SquashCommitlintFail,
  SquashCommitlintOffendingLine,
  SquashCommitMessage,
  squashCommitlintOffendingLines,
  squashPullRequestTitleMaxLength,
} from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { NodeChildProcessSpawner } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

const longSubject =
  "docs(agent-pool-doctrine): gate the Claude chain Codex step on ordinaryUsageAllowed (review round 2)";

describe("squash commitlint verdicts", () => {
  it("picks the remedy by rule family, then by offending line", () => {
    const over = (line: number) =>
      SquashCommitlintOffendingLine.make({ line, length: 116, text: Str.repeat(116)("x") });
    const render = (rules: ReadonlyArray<string>, lines: ReadonlyArray<SquashCommitlintOffendingLine>) =>
      renderSquashCommitlintVerdict(
        SquashCommitlintFail.make({
          rules: A.isReadonlyArrayNonEmpty(rules) ? rules : ["x-rule"],
          offendingLines: lines,
        })
      );
    // Header-family rules point at the PR title, even with no line over the limit.
    for (const rule of ["subject-case", "type-enum", "header-full-stop", "scope-empty", "header-max-length"]) {
      const line = render([rule], []);
      expect(line).toContain("PR title");
      expect(line).not.toContain("reword commit subjects");
    }
    // Body and footer rules point at the commits.
    const footer = render(["footer-max-line-length"], [over(7)]);
    expect(footer).not.toContain("PR title");
    expect(footer).toContain("reword commit subjects to 98 chars or fewer");
    // Line numbers back an unrecognised length rule, and both families can offend at once.
    expect(render(["x-rule"], [over(1)])).toContain("PR title");
    expect(render(["x-rule"], [over(1)])).not.toContain("reword commit subjects");
    const both = render(["header-max-length", "body-max-line-length"], [over(1), over(7)]);
    expect(both).toContain("PR title");
    expect(both).toContain("reword commit subjects");
    // Nothing recognised and nothing over the limit: both remedies.
    const unknown = render(["x-rule"], []);
    expect(unknown).toContain("PR title");
    expect(unknown).toContain("reword commit subjects");
  });

  it("exempts body URL lines while still reporting an overlong URL header", () => {
    const url = `* docs: see https://github.com/beep-effect/beep-effect/pull/1915#issuecomment-${Str.repeat(80)("9")}`;
    expect(Str.length(url)).toBeGreaterThan(COMMITLINT_MAX_LINE_LENGTH);
    const message = SquashCommitMessage.make({ header: `fix(docs): ${url} (#7)`, body: `${url}\n\n* ${longSubject}` });
    expect(A.map(squashCommitlintOffendingLines(message), (line) => line.line)).toEqual([1, 5]);
  });

  it("budgets the PR title at the line limit minus its (#n) suffix", () => {
    expect(squashPullRequestTitleMaxLength(1915)).toBe(92);
    expect(squashPullRequestTitleMaxLength(7)).toBe(95);
    expect(SQUASH_COMMIT_SUBJECT_MAX_LENGTH).toBe(98);
  });

  it("classifies a commitlint run: exit 0 passes, a named rule fails, anything else is no verdict", () => {
    const message = SquashCommitMessage.make({ header: "fix(x): y (#7)", body: `* ${longSubject}` });
    expect(
      classifyCommitlintRun(CommitlintRun.make({ exitCode: 0, output: "✔   found 0 problems, 0 warnings", message }))
        ._tag
    ).toBe("pass");
    const failed = classifyCommitlintRun(
      CommitlintRun.make({
        exitCode: 1,
        output:
          "⧗   input: ...\n✖   footer's lines must not be longer than 100 characters [footer-max-line-length]\n✖   found 1 problems, 0 warnings",
        message,
      })
    );
    expect(failed._tag).toBe("fail");
    if (failed._tag === "fail") {
      expect(failed.rules).toEqual(["footer-max-line-length"]);
      expect(A.map(failed.offendingLines, (line) => line.length)).toEqual([102]);
    }
    expect(renderSquashCommitlintVerdict(failed)).toMatch(/^footer-max-line-length at line 3 \(102 chars\): "\* docs/u);
    expect(renderSquashCommitlintVerdict(failed)).toContain("98 chars or fewer");
    const crashed = classifyCommitlintRun(
      CommitlintRun.make({ exitCode: 127, output: "bunx: command not found", message })
    );
    expect(crashed._tag).toBe("unavailable");
    expect(renderSquashCommitlintVerdict(crashed)).toContain("never a pass");
  });
});

const linted = (result: ScriptResult.Encoded) => {
  const spawner = ScriptedSpawner.make(() => result);
  return lintSquashCommitMessage(
    { repoRoot: "/repo" },
    SquashCommitMessage.make({ header: "not conventional (#1)", body: "" })
  ).pipe(
    Effect.map(({ verdict }) => ({ verdict, spawns: spawner.spawns })),
    provideSpawner(spawner)
  );
};

describe("squash commitlint run", () => {
  it.effect("lints the message with the checkout's own commitlint", () =>
    Effect.gen(function* () {
      const { spawns, verdict } = yield* linted({
        exit: 1,
        stdout: "✖   subject may not be empty [subject-empty]\n✖   type may not be empty [type-empty]",
      });
      expect(verdict).toMatchObject({ _tag: "fail", rules: ["subject-empty", "type-empty"] });
      expect(spawns).toMatchObject([{ command: "bunx", args: ["commitlint", "--verbose"], cwd: "/repo" }]);
    })
  );

  it.effect("gives no verdict when commitlint is absent or fails without a word", () =>
    Effect.gen(function* () {
      const absent = yield* linted(ScriptedSpawner.notFound("bunx"));
      expect(renderSquashCommitlintVerdict(absent.verdict)).toContain("bunx commitlint could not run");
      const silent = yield* linted({ exit: 2 });
      expect(renderSquashCommitlintVerdict(silent.verdict)).toContain(
        "commitlint exited 2 without naming a rule: no output"
      );
    })
  );
});

const fileSystem = Layer.merge(MemoryFileSystem.layer, Path.layer);
const platform = Layer.merge(fileSystem, NodeChildProcessSpawner.layer.pipe(Layer.provide(fileSystem)));

it.layer(platform, { timeout: "60 seconds" })("squash commitlint under the repository's own rules", (it) => {
  it.effect("rejects the header that made main red in #3687 and passes its lower-case form", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
      yield* fs.makeDirectory(repoRoot, { recursive: true });
      const lint = (header: string) =>
        lintSquashCommitMessage({ repoRoot }, SquashCommitMessage.make({ header, body: "" }));
      const red = yield* lint(
        "refactor(ci): RoutePlan registry consumed by change-profile, coverage and lint-policy scopes (#3687)"
      );
      expect(red.verdict).toMatchObject({ _tag: "fail", rules: ["subject-case"] });
      const green = yield* lint(
        "refactor(ci): route plan registry consumed by change-profile, coverage and lint-policy (#3687)"
      );
      expect(green.verdict._tag).toBe("pass");
    })
  );
});
