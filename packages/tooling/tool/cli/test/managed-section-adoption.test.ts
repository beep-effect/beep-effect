import { Git } from "@beep/git/Git";
import { buildExplorationProjection } from "@beep/repo-cli/commands/Explore";
import { extractGeneratedBlock, generatedBlockBegin, generatedBlockEnd } from "@beep/repo-cli/commands/Models";
import { PacketEventStoreLive } from "@beep/repo-cli/test/Goals";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

describe("Models generated block", () => {
  const block = (id: string, lines: ReadonlyArray<string>, eol = "\n") =>
    A.join([generatedBlockBegin(id), ...lines, generatedBlockEnd(id)], eol);

  it("keeps the beep-models marker spelling", () => {
    strictEqual(generatedBlockBegin("volume-pools"), "<!-- beep-models:begin volume-pools -->");
    strictEqual(generatedBlockEnd("volume-pools"), "<!-- beep-models:end volume-pools -->");
  });

  it("reads a stale second copy of a block as no block", () => {
    assertNone(extractGeneratedBlock(`${block("x", ["a"])}\n\n${block("x", ["a"])}\n`, "x"));
  });

  it("ignores markers that do not own their line and ids outside the key grammar", () => {
    assertNone(extractGeneratedBlock(`a ${generatedBlockBegin("x")}\nbody\nb ${generatedBlockEnd("x")}\n`, "x"));
    assertNone(extractGeneratedBlock(`${block("a b", ["body"])}\n`, "a b"));
  });

  it("reads a CRLF body with LF line endings, like the expected body", () => {
    assertSome(extractGeneratedBlock(`${block("x", ["one", "two"], "\r\n")}\r\n`, "x"), "one\ntwo");
  });

  it("leaves other blocks alone", () => {
    assertSome(extractGeneratedBlock(`${block("x", ["body"])}\n${generatedBlockBegin("y")}\n`, "x"), "body");
  });
});

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const testLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  PacketEventStoreLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  Git.layer.pipe(Layer.provide(NodeServices.layer))
);
const STATUS_BEGIN = "<!-- BEGIN GENERATED: EXPLORATION STATUS -->";
const STATUS_END = "<!-- END GENERATED: EXPLORATION STATUS -->";

const projectReadme = Effect.fnUntraced(function* (readmeContent: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-managed-section-adoption-" });
  const packet = path.join(root, "explorations", "alpha");
  yield* fs.makeDirectory(path.join(packet, "ops"), { recursive: true });
  yield* fs.writeFileString(
    path.join(packet, "ops", "manifest.json"),
    encodeJson({
      schemaVersion: "exploration-manifest/v1",
      exploration: { slug: "alpha", title: "Alpha", status: "active", stage: "research", updated: "2026-10-25" },
    })
  );
  yield* fs.writeFileString(path.join(packet, "README.md"), readmeContent);
  return yield* buildExplorationProjection(root);
});

const readmeWith = (status: string) => `# Alpha\n\n## Status\n\n${status}\n\n## Trail\n\n- kept\n`;
const projectedStatus = `${STATUS_BEGIN}\nStage: \`research\`\nStatus: \`active\`\n${STATUS_END}`;

describe("Explore Atlas README status region", () => {
  it.layer(testLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect("rewrites the region in place and keeps authored lines on both sides", () =>
      Effect.gen(function* () {
        const projection = yield* projectReadme(
          readmeWith(`Before.\n${STATUS_BEGIN}\nStage: \`capture\`\nStatus: \`parked\`\n${STATUS_END}\nAfter.`)
        );
        deepStrictEqual(projection.issues, []);
        strictEqual(projection.readmes[0]?.projected, readmeWith(`${projectedStatus}\n\nBefore.\nAfter.`));
      })
    );

    it.effect("reports a duplicated region as malformed markers", () =>
      Effect.gen(function* () {
        const region = `${STATUS_BEGIN}\nStage: \`capture\`\n${STATUS_END}`;
        const projection = yield* projectReadme(readmeWith(`${region}\n${region}`));
        assertTrue(A.some(projection.issues, (issue) => Str.includes("malformed generated markers")(issue.detail)));
        deepStrictEqual(projection.readmes, []);
      })
    );

    it.effect("reads a marker with trailing blanks and renders it canonically", () =>
      Effect.gen(function* () {
        const projection = yield* projectReadme(
          readmeWith(`${STATUS_BEGIN}  \nStage: \`capture\`\nStatus: \`active\`\n${STATUS_END}\t`)
        );
        deepStrictEqual(projection.issues, []);
        strictEqual(projection.readmes[0]?.projected, readmeWith(projectedStatus));
      })
    );

    it.effect("reads a marker with a doubled inner space and renders it canonically", () =>
      Effect.gen(function* () {
        const projection = yield* projectReadme(
          readmeWith(
            "<!-- BEGIN  GENERATED: EXPLORATION STATUS -->\nStage: `capture`\n<!--  END GENERATED: EXPLORATION STATUS -->"
          )
        );
        deepStrictEqual(projection.issues, []);
        strictEqual(projection.readmes[0]?.projected, readmeWith(projectedStatus));
      })
    );
  });
});
