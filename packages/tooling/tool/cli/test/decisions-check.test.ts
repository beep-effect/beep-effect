import { checkDecisions, decisionsFor } from "@beep/repo-cli/commands/Decisions";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { gitFixture, NodeTestLayer, withAncestorsHidden } from "./support/CommandTest.ts";

const lines = (...rows: ReadonlyArray<string>): string => `${A.join(rows, "\n")}\n`;

const decision = (governs: string, enforcedBy = "", body = "Raw DDL stays.\n\nRejected: drizzle-kit."): string =>
  lines(
    "---",
    "title: Raw DDL",
    "date: 2026-11-21",
    "reversal: Generate the DDL.",
    `governs: [${governs}]`,
    `enforcedBy: [${enforcedBy}]`,
    "---",
    "",
    body
  );

const DEMO = "packages/demo/decisions/2026-11-21";

const LINKED_FOLDER = "packages/demo/linked-src";

const BASE_FILES: Readonly<Record<string, string>> = {
  "bun.lock": "",
  "package.json": '{ "name": "root", "overrides": { "zod": "4.6.6" } }\n',
  "osv-scanner.toml": '[Owner]\nname = "practice"\n\n[[PackageOverrides]]\nname = "left-pad"\n',
  "packages/demo/package.json": "{}\n",
  "packages/demo/src/a.ts": lines(
    "// decision: raw-ddl",
    "const hidden = 1;",
    "const { odd } = hidden;",
    "export function shown() {}",
    "export default function () {}",
    "class C {}",
    "interface D {}",
    "type E = 1;",
    "enum F {}",
    'const text = "// decision: in-string"; // decision: raw-ddl',
    "const u = {",
    "  // decision: raw-ddl",
    "};"
  ),
  "packages/demo/test/a.test.ts": lines(
    'const decoy = "not a title";',
    'describe("guard", () => {',
    '  it.effect("refuses dashes", () => decoy);',
    '  it.each([1])("each title");',
    "});",
    "test(`template`);",
    "it(decoy);",
    "it();",
    '(0, it)("parenthesized");'
  ),
  [`${DEMO}-raw-ddl.md`]: decision(
    A.join(
      A.map(["hidden", "shown", "C", "D", "E", "F"], (name) => `src/a.ts#${name}`),
      ", "
    ),
    "test/a.test.ts#guard, test/a.test.ts#refuses dashes, test/a.test.ts#each title, test/a.test.ts#template, lint:beep/x"
  ),
  "decisions/2026-11-21-pinned.md": decision(
    "package.json#overrides.zod, osv-scanner.toml#left-pad, osv-scanner.toml#practice"
  ),
};

const makeCheckout = Effect.fn("DecisionsTest.makeCheckout")(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "decisions-check-" });
  yield* Effect.forEach(
    R.toEntries({ ...BASE_FILES, ...files }),
    Effect.fnUntraced(function* ([file, text]) {
      yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
      yield* fs.writeFileString(path.join(root, file), text);
    }),
    { concurrency: 1, discard: true }
  );
  yield* fs.symlink("src", path.join(root, LINKED_FOLDER));
  yield* gitFixture(root);
  return root;
});

const problemsOf = Effect.fn("DecisionsTest.problemsOf")(function* (files: Readonly<Record<string, string>>) {
  const report = yield* Effect.flatMap(makeCheckout(files), checkDecisions);
  return report.problems;
});

it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  describe("beep decisions", () => {
    it.effect(
      "passes package and root decisions whose anchors, enforcers and pointers resolve",
      Effect.fnUntraced(function* () {
        const report = yield* Effect.flatMap(makeCheckout({}), checkDecisions);
        expect(report).toEqual({ decisions: 2, goalDecisions: 0, unenforced: 1, pointers: 3, problems: [] });
      })
    );

    it.effect(
      "refuses anchors and enforcers that name nothing",
      Effect.fnUntraced(function* () {
        const file = `${DEMO}-raw-ddl.md`;
        const rootFile = "decisions/2026-11-21-pinned.md";
        const problems = yield* problemsOf({
          "packages/demo/README.md": "Demo.\n",
          "tsconfig.json": "// not plain JSON\n",
          [file]: decision(
            "README.md#x, src/a.ts#missing, src/gone.ts#x",
            "test/a.test.ts#not a title, package.json#name"
          ),
          [rootFile]: decision("package.json#overrides.gone, osv-scanner.toml#gone, tsconfig.json#a.b"),
        });
        expect(problems).toEqual([
          `${rootFile}  unresolved-anchor: governs osv-scanner.toml#gone: osv-scanner.toml has no top-level declaration named "gone".`,
          `${rootFile}  unresolved-anchor: governs package.json#overrides.gone: package.json has no top-level declaration named "overrides.gone".`,
          `${rootFile}  unresolved-anchor: governs tsconfig.json#a.b: tsconfig.json cannot be parsed.`,
          `${file}  unresolved-anchor: governs README.md#x: packages/demo/README.md is not a TypeScript or JavaScript file.`,
          `${file}  unresolved-anchor: governs src/a.ts#missing: packages/demo/src/a.ts has no top-level declaration named "missing".`,
          `${file}  unresolved-anchor: governs src/gone.ts#x: packages/demo/src/gone.ts is not a tracked file.`,
          `${file}  unresolved-enforcer: enforcedBy package.json#name: packages/demo/package.json is not a TypeScript or JavaScript file.`,
          `${file}  unresolved-enforcer: enforcedBy test/a.test.ts#not a title: packages/demo/test/a.test.ts has no describe/it/test call title named "not a title".`,
        ]);
      })
    );

    it.effect(
      "refuses a pointer that names no decision file of the package that owns the source",
      Effect.fnUntraced(function* () {
        const problems = yield* problemsOf({
          "packages/loose.ts": "// decision: raw-ddl\n",
          "packages/other/package.json": "{}\n",
          "packages/other/src/b.ts": "\n// decision: raw-ddl\nexport const y = 1;\n",
          "vitest.config.ts": "// decision: pinned\n",
        });
        expect(problems).toEqual([
          "packages/loose.ts:1  unresolved-pointer: decision: raw-ddl names no tracked decisions/<YYYY-MM-DD>-raw-ddl.md.",
          "packages/other/src/b.ts:2  unresolved-pointer: decision: raw-ddl names no tracked packages/other/decisions/<YYYY-MM-DD>-raw-ddl.md.",
        ]);
      })
    );

    it.effect(
      "reads pointers after code, once each, and none from JSX text, JSDoc or a template",
      Effect.fnUntraced(function* () {
        const problems = yield* problemsOf({
          "packages/demo/src/b.tsx": lines(
            "/**",
            " * const x = 1; // decision: in-jsdoc",
            " */",
            "export const Page = () => (",
            "  <p>",
            "    // decision: own-line-jsx-text",
            "    <b>x</b> // decision: jsx-text-after-an-element",
            "  </p>",
            "); // decision: after-jsx",
            "const s = `${Page} // decision: in-template",
            "`;",
            "call(s, /* first */ 1); // decision: after-call",
            "// decision: last-line"
          ),
        });
        expect(A.map(problems, (problem) => Str.split("  ")(problem)[0])).toEqual([
          "packages/demo/src/b.tsx:12",
          "packages/demo/src/b.tsx:13",
          "packages/demo/src/b.tsx:9",
        ]);
      })
    );

    it.effect(
      "checks tools and hidden folders",
      Effect.fnUntraced(function* () {
        const root = yield* makeCheckout({
          ".claude/hooks/guard.mjs": "// decision: missing\n",
          "tools/shim/package.json": "{}\n",
          "tools/shim/decisions/2026-11-21-shim-choice.md": decision("shim.js#s"),
          "tools/shim/shim.js": "// decision: shim-choice\nconst s = 1; // decision: missing\n",
        });
        const { decisions, pointers, problems } = yield* checkDecisions(root);
        expect({ decisions, pointers }).toEqual({ decisions: 3, pointers: 6 });
        expect(problems).toEqual([
          ".claude/hooks/guard.mjs:1  unresolved-pointer: decision: missing names no tracked decisions/<YYYY-MM-DD>-missing.md.",
          "tools/shim/shim.js:2  unresolved-pointer: decision: missing names no tracked tools/shim/decisions/<YYYY-MM-DD>-missing.md.",
        ]);
      })
    );

    it.effect(
      "asks a title, a date and a reversal of a goal decision, and allows a long body",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const goal = (rows: ReadonlyArray<string>) => lines("---", ...rows, "---", "", Str.repeat(13)("Line.\n"));
        const folder = "goals/demo/decisions";
        const required = ["title: Demo", "date: 2026-11-21", "reversal: Undo it."];
        const root = yield* makeCheckout({
          [`${folder}/2026-11-21-full.md`]: goal([...required, "kind: checkpoint", "lane: A", "pullRequest: 7"]),
          [`${folder}/2026-11-21-gone.md`]: goal(required),
          [`${folder}/2026-11-21-no-reversal.md`]: goal(A.take(required, 2)),
          [`${folder}/2026-11-22-other-day.md`]: goal(required),
          [`${folder}/notes.md`]: goal(required),
        });
        yield* fs.remove(`${root}/${folder}/2026-11-21-gone.md`);
        const { decisions, goalDecisions, problems } = yield* checkDecisions(root);
        expect({ decisions, goalDecisions }).toEqual({ decisions: 2, goalDecisions: 5 });
        expect(problems).toHaveLength(4);
        expect(problems[0]).toBe(`${folder}/2026-11-21-gone.md  invalid-file: missing from the working tree.`);
        expect(problems[1]).toContain(
          "no-reversal.md  invalid-file: frontmatter does not decode as GoalDecisionFrontmatter"
        );
        expect(problems[2]).toContain("other-day.md  invalid-file: frontmatter date 2026-11-21 differs");
        expect(problems[3]).toContain("notes.md  invalid-file: file name is not <YYYY-MM-DD>-<topic>.md");
      })
    );

    it.effect(
      "refuses a decision file without frontmatter, with broken YAML and with pull request 0",
      Effect.fnUntraced(function* () {
        const folder = "goals/demo/decisions";
        const problems = yield* problemsOf({
          [`${folder}/2026-11-21-bare.md`]: "Only prose.\n",
          [`${folder}/2026-11-21-broken.md`]: lines("---", "title: [open", "---", "", "Body."),
          [`${folder}/2026-11-21-zero.md`]: lines(
            "---",
            "title: Demo",
            "date: 2026-11-21",
            "reversal: Undo it.",
            "pullRequest: 0",
            "---",
            "",
            "Body."
          ),
        });
        expect(problems).toHaveLength(3);
        expect(problems[0]).toContain("2026-11-21-bare.md  invalid-file: missing YAML frontmatter (");
        expect(problems[1]).toContain(
          "2026-11-21-broken.md  invalid-file: frontmatter does not decode as GoalDecisionFrontmatter"
        );
        expect(problems[2]).toContain(
          "2026-11-21-zero.md  invalid-file: frontmatter does not decode as GoalDecisionFrontmatter"
        );
        expect(problems[2]).toContain("pullRequest");
      })
    );

    it.effect(
      "refuses a second file with one slug, a misplaced file, a bad name, an unknown key, a long body and a fence",
      Effect.fnUntraced(function* () {
        const good = decision("src/a.ts#shown");
        const problems = yield* problemsOf({
          "packages/demo/decisions/2026-11-20-raw-ddl.md": Str.replace("2026-11-21", "2026-11-20")(good),
          "packages/demo/src/decisions/2026-11-21-nested.md": good,
          "packages/demo/decisions/notes.md": good,
          [`${DEMO}-key.md`]: Str.replace("title:", "pr: 1\ntitle:")(good),
          [`${DEMO}-long.md`]: decision("src/a.ts#shown", "", Str.repeat(13)("Line.\n")),
          [`${DEMO}-fence.md`]: decision("src/a.ts#shown", "", "```ts\n```"),
        });
        const expected = [
          `${DEMO}-fence.md  invalid-file: the body must be prose without code fences.`,
          `${DEMO}-key.md  invalid-file: frontmatter has key(s) outside DecisionFrontmatter: pr `,
          `${DEMO}-long.md  invalid-file: the body must be at most 12 lines.`,
          `${DEMO}-raw-ddl.md  duplicate-slug: another decision file in this package has the same slug.`,
          "packages/demo/decisions/notes.md  invalid-file: file name is not <YYYY-MM-DD>-<topic>.md",
          "packages/demo/src/decisions/2026-11-21-nested.md  misplaced-file: decision files live directly under <package>/decisions/; packages/demo/src has no tracked package.json.",
        ];
        expect(problems).toHaveLength(expected.length);
        A.forEach(expected, (start, index) => {
          expect(problems[index]).toContain(start);
        });
      })
    );

    it.effect(
      "names a tracked source file, anchor file or decision file that is missing from the working tree",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* makeCheckout({});
        yield* fs.remove(`${root}/packages/demo/src/a.ts`);
        yield* fs.remove(`${root}/decisions/2026-11-21-pinned.md`);
        const { pointers, problems } = yield* checkDecisions(root);
        expect(pointers).toBe(0);
        expect(problems[0]).toBe("decisions/2026-11-21-pinned.md  invalid-file: missing from the working tree.");
        expect(problems[1]).toContain("packages/demo/src/a.ts is missing from the working tree.");
      })
    );

    it.effect(
      "fails outside a repository and when git cannot list the index",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const bare = yield* fs.makeTempDirectoryScoped({ prefix: "decisions-bare-" });
        const outside = yield* checkDecisions(bare).pipe(withAncestorsHidden(bare), Effect.flip);
        expect(outside.message).toContain("Failed to locate the repository root");
        yield* fs.writeFileString(`${bare}/.git`, "gitdir: ./missing\n");
        yield* fs.writeFileString(`${bare}/bun.lock`, "");
        const unlisted = yield* Effect.flip(decisionsFor(bare, ["a.ts"]));
        expect(unlisted.message).toContain("git ls-files failed");
      })
    );

    it.effect(
      "lists the decisions governing a file or a declaration",
      Effect.fnUntraced(function* () {
        const root = yield* makeCheckout({});
        const byFile = yield* decisionsFor(root, ["package.json"]);
        const byName = yield* decisionsFor(`${root}/packages/demo`, ["src/a.ts#shown"]);
        const unrelated = yield* decisionsFor(root, ["packages/demo/src/a.ts#u", "packages/demo/test/a.test.ts"]);
        expect(byFile).toEqual([
          { file: "decisions/2026-11-21-pinned.md", title: "Raw DDL", governs: ["package.json#overrides.zod"] },
        ]);
        expect(byName).toEqual([
          { file: `${DEMO}-raw-ddl.md`, title: "Raw DDL", governs: ["packages/demo/src/a.ts#shown"] },
        ]);
        expect(unrelated).toEqual([]);
      })
    );
  });
});
