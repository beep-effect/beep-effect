import { Git, LsFilesEntry } from "@beep/git/Git";
import { CommandTree, docsCommand, findDeadDocReferences } from "@beep/repo-cli/commands/Docs";
import { it } from "@beep/test-runner";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as R from "effect/Record";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit } from "./support/CommandTest.ts";

const root = Command.make("beep").pipe(
  Command.withSubcommands([
    Command.make("lint").pipe(Command.withSubcommands([Command.make("policy")])),
    Command.make("docs").pipe(Command.withSubcommands([Command.make("links")])),
    Command.make("yeet").pipe(
      Command.withAlias("y"),
      Command.withSubcommands([Command.make("job").pipe(Command.withSubcommands([Command.make("wait")]))])
    ),
  ])
);

const deadIn = (text: string, readsCommands = true): ReadonlyArray<string> =>
  A.map(
    findDeadDocReferences({
      file: "docs/page.md",
      text,
      readsCommands,
      paths: HashSet.make("docs/here.md", "docs/my file.md", "docs/a#b.md"),
      resolve: (_file, target) => `docs/${target}`,
      root,
    }),
    ({ line, message }) => `${line} ${message}`
  );

describe("findDeadDocReferences", () => {
  it("refuses dead inline, wrapped, image and reference links with their line", () => {
    expect(
      deadIn("[a](gone.md)\n\n[wrapped\nlabel](gone.md#part)\n![i](<gone.png>)\n\n[ref]: gone-ref.md\n[b](a(1).md)")
    ).toStrictEqual([
      "1 dead link: gone.md",
      "3 dead link: gone.md#part",
      "5 dead link: gone.png",
      "7 dead link: gone-ref.md",
      "8 dead link: a(1).md",
    ]);
  });

  it("accepts live, encoded, external, anchor and absolute links, and footnotes", () => {
    expect(
      deadIn(
        "[a](here.md#x) [b](my%20file.md) [c](https://x.test/y) [d](mailto:a@x.test) [e](#top) [f](/root)\n\n[^1]: note"
      )
    ).toStrictEqual([]);
  });

  it("refuses a link with a malformed escape", () => {
    expect(deadIn("[a](here%.md)")).toStrictEqual(["1 malformed escape in link: here%.md"]);
  });

  it("refuses dead links after a one-line code span and in quoted or listed definitions", () => {
    expect(deadIn("```one line```\n[a](gone.md)\n\n> [r]: gone.md\n\n- [r]: gone.md")).toStrictEqual([
      "2 dead link: gone.md",
      "4 dead link: gone.md",
      "6 dead link: gone.md",
    ]);
  });

  it("refuses a dead link in a table cell", () => {
    expect(deadIn("| a |\n| --- |\n| [a](gone.md) |")).toStrictEqual(["3 dead link: gone.md"]);
  });

  it("accepts targets in angle brackets, an encoded hash and an empty target", () => {
    expect(deadIn("[b](<my file.md>) [c](a%23b.md) [d]() www.x.test a@x.test")).toStrictEqual([]);
  });

  it("reads no link in an HTML comment, indented code or escaped brackets", () => {
    expect(deadIn("<!-- [a](gone.md) -->\n\n    [b](gone.md)\n\n\\[c](gone.md)")).toStrictEqual([]);
  });

  it("reports a document that the parser cannot read", () => {
    expect(deadIn(`${Str.repeat(20_000)("> ")}a`)).toStrictEqual([
      "1 unreadable Markdown: the parser failed on this document",
    ]);
  });

  it("reads no links inside code", () => {
    expect(deadIn("`[a](gone.md)`\n\n```md\n[b](gone.md)\n```\n\n~~~\n[c](gone.md)\n~~~\n")).toStrictEqual([]);
  });

  it("refuses unknown commands in inline code and fenced blocks with their line", () => {
    expect(
      deadIn(
        "`bun run beep nope`\n\n- run `bun run beep\n  yeet nope`\n\n```sh\necho\nbun run beep yeet job nope --x\n```\n\n````md\nbun run beep lint nope"
      )
    ).toStrictEqual([
      "1 unknown command: bun run beep nope",
      "3 unknown command: bun run beep yeet nope",
      "8 unknown command: bun run beep yeet job nope",
      "12 unknown command: bun run beep lint nope",
    ]);
  });

  it("reads a command over continued lines and in capital letters", () => {
    expect(
      deadIn(
        A.join(
          [
            "```sh",
            "bun run beep \\",
            "  nope links",
            "bun run beep yeet \\",
            "  job \\",
            "  nope --x",
            "bun run \\",
            "  beep docs \\",
            "  links",
            "bun run beep DOCS links",
            "```",
          ],
          "\n"
        )
      )
    ).toStrictEqual([
      "2 unknown command: bun run beep nope links",
      "4 unknown command: bun run beep yeet job nope",
      "10 unknown command: bun run beep DOCS links",
    ]);
  });

  it("counts the lines of indented code and of fences in quotes and lists", () => {
    expect(
      deadIn(
        "text\n\n    echo\n    bun run beep nope\n\n> ```sh\n> bun run beep nope\n> ```\n\n- a\n\n   ~~~\n   bun run beep nope\n   ~~~"
      )
    ).toStrictEqual([
      "4 unknown command: bun run beep nope",
      "7 unknown command: bun run beep nope",
      "13 unknown command: bun run beep nope",
    ]);
  });

  it("accepts known commands, aliases, root quality tasks, arguments, flags and placeholders", () => {
    expect(
      deadIn(
        A.join(
          [
            "`bun run beep yeet job wait abc`",
            "`bun run beep y job`",
            "`bun run beep yeet`",
            "`bun run beep check everything`",
            "`bun run beep lint policy`",
            "`bun run beep yeet <verb>`",
            "`bun run beep yeet a|b`",
            "`bun run beep --help nope`",
            "bun run beep nope",
          ],
          "\n\n"
        )
      )
    ).toStrictEqual([]);
  });

  it("skips commands in documents whose commands are not ours", () => {
    expect(deadIn("`bun run beep nope` [a](gone.md)", false)).toStrictEqual(["1 dead link: gone.md"]);
  });
});

const goalSpec = (status: string, body = ""): string => `---\nstatus: ${status}\n---\n\n${body}`;

const checkoutLayer = (files: Readonly<Record<string, string>>, indexed: ReadonlyArray<string> = []) =>
  Layer.mergeAll(
    NodeServices.layer,
    TestConsole.layer,
    Layer.succeed(CommandTree, root),
    MemoryFileSystem.layerWith({
      [`${process.cwd()}/bun.lock`]: "",
      ...R.mapKeys(files, (file) => `${process.cwd()}/${file}`),
    }),
    Git.layerTest({
      lsFiles: () =>
        Effect.succeed(
          A.map(A.appendAll(R.keys(files), indexed), (path) =>
            LsFilesEntry.make({ mode: "100644", oid: Str.repeat(40)("0"), stage: 0, path })
          )
        ),
      untrackedFiles: () => Effect.succeed(["docs/new.md"]),
    })
  );

const runDocsLinks = Command.runWith(docsCommand, { version: "0.0.0" })(["links"]);

it.layer(
  checkoutLayer({
    "AGENTS.md": "[a](gone.md)\n\n`bun run beep knowledge doctor`",
    ".claude/skills/theirs/SKILL.md": "[a](gone.md) `bun run beep nope`",
    "skills-lock.json": '{ "skills": { "theirs": { "_tag": "vendored" } } }',
  })
)("beep docs links in a checkout with dead references", (it) => {
  it.effect(
    "names every dead reference of a live document and exits 1",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(runDocsLinks);
      const errorLines = yield* TestConsole.errorLines;
      const logLines = yield* TestConsole.logLines;
      expectReportedExit(exit);
      expect(A.take(errorLines, 3)).toStrictEqual([
        "AGENTS.md:1 dead link: gone.md",
        "AGENTS.md:3 unknown command: bun run beep knowledge doctor",
        ".claude/skills/theirs/SKILL.md:1 dead link: gone.md",
      ]);
      expect(A.takeRight(logLines, 1)).toStrictEqual(["[docs:links] documents=2 findings=3"]);
    })
  );
});

it.layer(
  checkoutLayer({
    "goals/no-status/SPEC.md": "# No status",
    "goals/no-spec/PLAN.md": "[a](gone.md)",
  })
)("beep docs links in a checkout with goals that show no status", (it) => {
  it.effect(
    "names each goal and still reads its documents",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(runDocsLinks);
      const errorLines = yield* TestConsole.errorLines;
      const rule = "SPEC.md must start with a `---` block that holds `status: active`, `done` or `dropped`";
      expectReportedExit(exit);
      expect(A.take(errorLines, 3)).toStrictEqual([
        `goals/no-status/SPEC.md:1 ${rule}`,
        `goals/no-spec/SPEC.md:1 ${rule}`,
        "goals/no-spec/PLAN.md:1 dead link: gone.md",
      ]);
    })
  );
});

it.layer(
  checkoutLayer(
    {
      "docs/README.md": "[r](..) [n](new.md) [d](../docs/) `bun run beep docs links`",
      "docs/reports/old.md": "[a](gone.md)",
      "goals/README.md": "[o](./open/SPEC.md)",
      "goals/open/SPEC.md": goalSpec("active", "[d](./decisions/)"),
      "goals/open/decisions/2026-12-26-a.md": "[a](gone.md)",
      "goals/open/research/PLAN.md": "[a](gone.md)",
      "goals/done/PLAN.md": "[a](gone.md)",
      "goals/done/SPEC.md": goalSpec("done", "[a](gone.md)"),
      "goals/dropped/SPEC.md": goalSpec("dropped", "[a](gone.md)"),
      "goals/law-docketing-reliability/SPEC.md": "[a](gone.md)",
      "packages/a/README.md": "[a](gone.md)",
    },
    ["docs/absent-from-this-checkout.md"]
  )
)("beep docs links in a checkout without dead references", (it) => {
  it.effect(
    "passes live links and leaves dated records, closed and held goals and other files unread",
    Effect.fnUntraced(function* () {
      yield* runDocsLinks;
      const logLines = yield* TestConsole.logLines;
      expect(A.takeRight(logLines, 1)).toStrictEqual(["[docs:links] documents=3 findings=0"]);
    })
  );
});
