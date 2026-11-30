import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  readAskingBenjaminBlock,
  readAskingBenjaminSource,
} from "@beep/repo-cli/commands/Models/internal/AskingBenjamin";
import { ModelsLocatorWrite } from "@beep/repo-cli/commands/Models/Models.manifest.schemas";
import { modelsApplySpans, modelsWriteSpans } from "@beep/repo-cli/commands/Models/Models.spans";
import { describe, it, layer } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

const block =
  "<!-- BEGIN asking-benjamin (ruling R14).\n     Owned by beep. -->\n## Asking Benjamin\n<!-- END asking-benjamin -->";
const stale = Str.replace("## Asking Benjamin", "## Stale instructions")(block);
const mirror = "<!-- Junie mirror of ~/.claude/CLAUDE.md, fixture. -->\n\nJunie-only text\n";
const unopened = "Intro\n<!-- END asking-benjamin -->\n";
const unterminated = `Intro\n${Str.replace("<!-- END asking-benjamin -->", "")(block)}\n`;
const reversed = "<!-- END asking-benjamin -->\n<!-- BEGIN asking-benjamin (R14). -->\n";
const unclosedOpening = "<!-- BEGIN asking-benjamin (R14).\nbody\n<!-- END asking-benjamin -->\n";
const renamedEnd = `${Str.replace("asking-benjamin -->", "asking-benjamin-x -->")(block)}\n`;

const write = (junieMirror: boolean) =>
  ModelsLocatorWrite.make({ locator: { _tag: "asking-benjamin-block", junieMirror }, expected: block });

const project = Effect.fnUntraced(function* (content: string, junieMirror: boolean) {
  const spans = yield* modelsWriteSpans(content, write(junieMirror));
  return yield* modelsApplySpans(content, spans);
});

const projectAll = (contents: ReadonlyArray<string>, junieMirror: boolean) =>
  Effect.forEach(contents, (content) => project(content, junieMirror), { concurrency: 1 });

const refusals = (contents: ReadonlyArray<string>, junieMirror: boolean) =>
  Effect.forEach(
    contents,
    (content) => Effect.flip(modelsWriteSpans(content, write(junieMirror))).pipe(Effect.map((error) => error.message)),
    { concurrency: 1 }
  );

describe("Asking Benjamin block projection", () => {
  it.effect("inserts the block into an empty file and after a prefix with one blank line", () =>
    Effect.gen(function* () {
      const projected = yield* projectAll(["", "Global instructions\n", "Global instructions"], false);
      deepStrictEqual(projected, [
        `${block}\n`,
        `Global instructions\n\n${block}\n`,
        `Global instructions\n\n${block}\n`,
      ]);
    })
  );

  it.effect("replaces a stale block in place and leaves a current one untouched", () =>
    Effect.gen(function* () {
      const projected = yield* projectAll([`Intro\n\n${stale}\n\nTail\n`, `Intro\n\n${stale}`], false);
      deepStrictEqual(projected, [`Intro\n\n${block}\n\nTail\n`, `Intro\n\n${block}`]);
      const current = yield* modelsWriteSpans(`Intro\n\n${block}\n`, write(false));
      assertTrue(A.isReadonlyArrayEmpty(current));
    })
  );

  it.effect(
    "puts the Junie copy before the mirror marker, one blank line each side, and keeps the mirror byte for byte",
    () =>
      Effect.gen(function* () {
        const projected = yield* projectAll(
          [`Global\n\n${mirror}`, `Global\n${mirror}`, mirror, `Global\n\n${stale}\n\n${mirror}`],
          true
        );
        deepStrictEqual(projected, [
          `Global\n\n${block}\n\n${mirror}`,
          `Global\n\n${block}\n\n${mirror}`,
          `${block}\n\n${mirror}`,
          `Global\n\n${block}\n\n${mirror}`,
        ]);
      })
  );

  it.effect("refuses a second, unterminated or unopened block", () =>
    Effect.gen(function* () {
      const messages = yield* refusals([`${block}\n\n${block}\n`, unterminated, unopened], false);
      deepStrictEqual(messages, A.replicate("Expected one complete Asking Benjamin block.", 3));
    })
  );

  it.effect("refuses an END before the BEGIN, an unclosed opening comment, or text after the END marker", () =>
    Effect.gen(function* () {
      const messages = yield* refusals([reversed, unclosedOpening, `${block} trailing\n`, renamedEnd], false);
      deepStrictEqual(messages, A.replicate("Malformed Asking Benjamin markers.", 4));
    })
  );

  it.effect("refuses a Junie file without one mirror marker or with the block after it", () =>
    Effect.gen(function* () {
      const messages = yield* refusals(
        ["Global\n", `Global\n\n${mirror}${mirror}`, `Global\n\n${mirror}\n${block}\n`],
        true
      );
      deepStrictEqual(messages, [
        "Expected one Junie mirror marker.",
        "Expected one Junie mirror marker.",
        "Asking Benjamin must precede the Junie mirror marker.",
      ]);
    })
  );

  it.effect("reads a projected block, and yields none for an absent block or a malformed or misplaced one", () =>
    Effect.gen(function* () {
      const projected = yield* readAskingBenjaminBlock(`Intro\n\n${block}\n`, false);
      assertSome(projected, block);
      const beforeMirror = yield* readAskingBenjaminBlock(true)(`Global\n\n${block}\n\n${mirror}`);
      assertSome(beforeMirror, block);
      const unread = yield* Effect.forEach(
        [
          readAskingBenjaminBlock("Global\n", false),
          readAskingBenjaminBlock(`${block}\n\n${block}\n`, false),
          readAskingBenjaminBlock(reversed, false),
          readAskingBenjaminBlock(`Global\n\n${mirror}\n${block}\n`, true),
        ],
        Effect.map(O.isNone),
        { concurrency: 1 }
      );
      deepStrictEqual(unread, A.replicate(true, 4));
    })
  );
});

layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "30 seconds" })((it) => {
  it.effect("reads the policy source only as one exact block, and refuses padding, absence or malformed markers", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repo = "/checkout";
      yield* fs.makeDirectory(repo, { recursive: true });
      const packet = path.join(repo, "goals", "agent-pool-doctrine");
      const file = path.join(packet, "asking-benjamin.block.md");
      const read = Effect.fnUntraced(function* (content: string) {
        yield* fs.writeFileString(file, content);
        return yield* Effect.flip(readAskingBenjaminSource(repo)).pipe(Effect.map((error) => error.message));
      });

      const beforePacket = yield* readAskingBenjaminSource(repo);
      assertNone(beforePacket);
      yield* fs.makeDirectory(packet, { recursive: true });
      yield* fs.writeFileString(file, `${block}\n`);
      const exact = yield* readAskingBenjaminSource(repo);
      assertSome(exact, block);

      const padded = yield* read(`Intro\n${block}\n`);
      const absent = yield* read("No block here.\n");
      const unterminatedNewline = yield* read(block);
      const malformed = yield* read(`${block} trailing\n`);
      deepStrictEqual(
        [padded, absent, unterminatedNewline],
        A.replicate(`Expected one complete Asking Benjamin block in ${file}.`, 3)
      );
      assertTrue(Str.startsWith(`Cannot load Asking Benjamin source at ${file}.`)(malformed));
    })
  );
});
