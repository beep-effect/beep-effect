import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { bodyCommand } from "@beep/repo-cli/commands/Pr/Body.command";
import { OPEN_FOOTER } from "@beep/repo-cli/commands/Pr/internal/BodyFooter";
import { expect, it } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { bodyFile, encodeJson, printedLines, stdinOf, writesOf } from "./support/PrCommandTest.ts";

const LIVE_FOOTER = "---\n\n<!-- yeet-provenance:start -->\nWritten by an older command.\n<!-- yeet-provenance:end -->";
const WINDOWS_FOOTER =
  "---\r\n\r\n<!-- yeet-provenance:start -->\r\nSaved in a browser.\r\n<!-- yeet-provenance:end -->";
const EDIT = "gh pr edit 7 --body-file -";

const BODIES: ReadonlyArray<{
  readonly when: string;
  readonly live: string;
  readonly text: string;
  readonly written: string;
}> = [
  {
    when: "keeps the footer of the live body",
    live: `Old.\n\n${LIVE_FOOTER}\n`,
    text: "New.\n",
    written: `New.\n\n${LIVE_FOOTER}`,
  },
  {
    when: "keeps a footer that a browser saved with other line breaks",
    live: `Old.\r\n\r\n${WINDOWS_FOOTER}`,
    text: "New.",
    written: `New.\n\n${WINDOWS_FOOTER}`,
  },
  {
    when: "drops the footer of the file for the live one",
    live: `${LIVE_FOOTER}\n\nA bot wrote this.`,
    text: `New.\n\n${OPEN_FOOTER}\n\nMore.\n`,
    written: `New.\n\nMore.\n\n${LIVE_FOOTER}`,
  },
  {
    when: "drops every footer of a file that has two",
    live: `Old.\n\n${LIVE_FOOTER}`,
    text: `New.\n\n${OPEN_FOOTER}\n\nMore.\n\n${LIVE_FOOTER}\n`,
    written: `New.\n\nMore.\n\n${LIVE_FOOTER}`,
  },
  {
    when: "writes the footer alone for an empty file",
    live: `Old.\n\n${LIVE_FOOTER}`,
    text: "",
    written: LIVE_FOOTER,
  },
  { when: "adds no footer to a body without one", live: "Old.", text: `New.\n\n${OPEN_FOOTER}`, written: "New." },
  {
    when: "takes a start without an end for no footer",
    live: "Old.\n\n---\n\n<!-- yeet-provenance:start -->",
    text: "New.",
    written: "New.",
  },
];

const runBody = Command.runWith(bodyCommand, { version: "test" });

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep pr body", (it) => {
  it.effect.each(BODIES)("$when", ({ live, text, written }) =>
    Effect.gen(function* () {
      const stdout = yield* encodeJson({ body: live, headRefOid: "abc", isDraft: false, labels: [], state: "OPEN" });
      const file = yield* bodyFile(text);
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const lines = yield* runBody(["7", "--body-file", file]).pipe(printedLines(spawner));
      expect(lines).toEqual(["Changed the body of #7."]);
      expect(spawner.spawns).toHaveLength(2);
      expect(writesOf(spawner)).toEqual([EDIT]);
      const body = yield* stdinOf(spawner.spawns[1]);
      expect(body).toBe(written);
    })
  );

  it.effect(
    "writes nothing when the live body cannot be read",
    Effect.fnUntraced(function* () {
      const file = yield* bodyFile("New.");
      const spawner = ScriptedSpawner.make(() => ({ exit: 1, stderr: "no such pull request" }));
      const failure = yield* runBody(["7", "--body-file", file]).pipe(printedLines(spawner), Effect.flip);
      expect(failure.message).toContain("no such pull request");
      expect(spawner.spawns).toHaveLength(1);
      expect(writesOf(spawner)).toEqual([]);
    })
  );

  it.effect(
    "runs no program at all when the file does not exist",
    Effect.fnUntraced(function* () {
      const file = yield* bodyFile("New.");
      const spawner = ScriptedSpawner.make(() => ({}));
      const refusal = yield* runBody(["7", "--body-file", `${file}.missing`]).pipe(printedLines(spawner), Effect.flip);
      expect(refusal).toMatchObject({ _tag: "ShowHelp", errors: [{ option: "body-file" }] });
      expect(spawner.spawns).toEqual([]);
    })
  );
});
