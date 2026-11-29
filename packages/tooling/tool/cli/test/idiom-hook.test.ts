import { IdiomHookOutput, idiomHookOutput, parseIdiomSource } from "@beep/repo-cli/commands/IdiomHook";
import { schemaIdiomHookOutput } from "@beep/repo-cli/commands/SchemaIdioms";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constFalse, constTrue } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import type { IdiomScanner } from "@beep/repo-cli/commands/IdiomHook";

const SOURCE = "export const a = 1; // TODO first\nexport const b = 2; // TODO second\n";

const todoLines = (text: string): ReadonlyArray<string> =>
  A.filter(Str.split(text, "\n"), (line) => Str.isNonEmpty(line) && !Str.startsWith("//")(line));

const todoScanner: IdiomScanner<string> = {
  id: "todo",
  accepts: Str.endsWith(".ts"),
  hints: (source, parsed) => (A.isReadonlyArrayNonEmpty(parsed.errors) ? A.empty() : todoLines(source.text)),
  keyParts: (hint) => [hint],
  detailLimit: 8,
  render: (hints) => `[todo] ${A.join(hints, " / ")}`,
};

const countScanner: IdiomScanner<number> = {
  id: "count",
  accepts: constTrue,
  hints: (source) => [Str.length(source.text)],
  keyParts: (hint) => ["length", `${hint}`],
  detailLimit: 8,
  render: (hints) => `[count] ${A.join(A.map(hints, String), ",")}`,
};

const silentScanner: IdiomScanner<string> = {
  id: "silent",
  accepts: constTrue,
  hints: () => A.empty(),
  keyParts: (hint) => [hint],
  detailLimit: 8,
  render: () => "[silent]",
};

const refusingScanner: IdiomScanner<string> = {
  id: "refusing",
  accepts: constFalse,
  hints: () => ["never"],
  keyParts: (hint) => [hint],
  detailLimit: 8,
  render: () => "[refusing]",
};

const decodeHookOutput = S.decodeEffect(S.fromJsonString(IdiomHookOutput));

const encodeJson = S.encodeEffect(S.fromJsonString(S.Unknown));

const StateEntries = S.String.pipe(S.Array, S.fromJsonString);

const contextOf = (output: O.Option<string>) =>
  O.match(output, {
    onNone: () => Effect.succeed(""),
    onSome: (line) => Effect.map(decodeHookOutput(line), (decoded) => decoded.hookSpecificOutput.additionalContext),
  });

const writePayload = (file: string, content: string) =>
  encodeJson({ session_id: "s1", tool_name: "Write", tool_input: { file_path: file, content } });

const sourceFile = Effect.fn(function* (name: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  const file = path.join(root, name);
  yield* fs.writeFileString(file, text);
  return { root, file };
});

it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
  it.effect("joins one message per scanner with new hints, in scanner order", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { root, file } = yield* sourceFile("Todo.ts", SOURCE);
      const stdin = yield* writePayload(file, SOURCE);
      const scanners = [refusingScanner, silentScanner, todoScanner, countScanner];
      const state = O.some(path.join(root, "state.json"));
      const first = yield* idiomHookOutput(scanners, stdin, state);
      const context = yield* contextOf(first);
      expect(Str.split(context, "\n")).toEqual([
        "[todo] export const a = 1; // TODO first / export const b = 2; // TODO second",
        `[count] ${Str.length(SOURCE)}`,
      ]);
      const again = yield* idiomHookOutput(scanners, stdin, state);
      assertNone(again);
    })
  );

  it.effect("remembers only the hints a scanner lists in detail, so a folded hint shows again", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { root, file } = yield* sourceFile("Todo.ts", SOURCE);
      const stdin = yield* writePayload(file, SOURCE);
      const state = O.some(path.join(root, "state.json"));
      const listsOne = [{ ...todoScanner, detailLimit: 1 }];
      const first = yield* idiomHookOutput(listsOne, stdin, state).pipe(Effect.flatMap(contextOf));
      const second = yield* idiomHookOutput(listsOne, stdin, state).pipe(Effect.flatMap(contextOf));
      const third = yield* idiomHookOutput(listsOne, stdin, state);
      expect([first, second]).toEqual([
        "[todo] export const a = 1; // TODO first / export const b = 2; // TODO second",
        "[todo] export const b = 2; // TODO second",
      ]);
      assertNone(third);
    })
  );

  it.effect("prints nothing when no scanner accepts the file or none has hints", () =>
    Effect.gen(function* () {
      const { file } = yield* sourceFile("Todo.ts", SOURCE);
      const stdin = yield* writePayload(file, SOURCE);
      const refused = yield* idiomHookOutput([refusingScanner], stdin, O.none());
      const silent = yield* idiomHookOutput([silentScanner], stdin, O.none());
      const noScanners = yield* idiomHookOutput([], stdin, O.none());
      assertNone(refused);
      assertNone(silent);
      assertNone(noScanners);
    })
  );

  it.effect("parses a file once for every scanner, as TSX when the path says so", () =>
    Effect.gen(function* () {
      const tsx = parseIdiomSource("View.tsx", "export const v = <div />;\n");
      const ts = parseIdiomSource("export const v = <div />;\n")("View.ts");
      expect([A.length(tsx.errors), A.isReadonlyArrayNonEmpty(ts.errors)]).toEqual([0, true]);
      const { file } = yield* sourceFile("Broken.ts", "export const = ;\n");
      const stdin = yield* writePayload(file, "export const = ;\n");
      const broken = yield* idiomHookOutput([todoScanner], stdin, O.none());
      assertNone(broken);
    })
  );

  it.effect("keys a schema idiom hint by the digest of its session, file, field and kind, as before the split", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const digest = yield* Digest.Digest;
      const text = 'import * as S from "effect/Schema";\nexport const Wire = S.Struct({ timeoutMs: S.Number });\n';
      const { root, file } = yield* sourceFile("Wire.ts", text);
      const statePath = path.join(root, "state.json");
      const stdin = yield* writePayload(file, text);
      const output = yield* schemaIdiomHookOutput(stdin, O.some(statePath));
      assertTrue(O.isSome(output));
      const stored = yield* fs.readFileString(statePath).pipe(Effect.flatMap(S.decodeEffect(StateEntries)));
      const key = yield* encodeJson(["s1", file, "timeoutMs", "duration"]);
      const expected = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(key));
      expect(stored).toEqual([expected]);
    })
  );
});
