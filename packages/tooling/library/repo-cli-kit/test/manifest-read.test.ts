import { DegradedManifestFieldError, manifestDecoder, manifestParser } from "@beep/repo-cli-kit/ManifestRead";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertInstanceOf, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";

describe("manifestParser", () => {
  it.effect("reads the fields it names through RepoManifest", () =>
    Effect.gen(function* () {
      const manifest = yield* manifestParser(["name", "scripts", "private"])(
        '{"name":"@beep/demo","scripts":{"check":"tsc"},"private":true}'
      );

      strictEqual(manifest.name, "@beep/demo");
      deepStrictEqual(manifest.scripts, { check: "tsc" });
      assertTrue(manifest.private === true);
    })
  );

  it.effect("fails when a field it reads is present in the wrong JSON shape", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(manifestParser(["name", "private"])('{"name":"@beep/demo","private":"yes"}'));

      assertInstanceOf(error, DegradedManifestFieldError);
      deepStrictEqual(error.fields, ["private"]);
    })
  );

  it.effect("ignores malformed and valid fields outside the selection", () =>
    Effect.gen(function* () {
      const manifest = yield* manifestParser(["name"])('{"name":"@beep/demo","scripts":7,"private":true}');

      strictEqual(manifest.name, "@beep/demo");
      strictEqual(manifest.scripts, undefined);
      strictEqual(manifest.private, undefined);
    })
  );

  it.effect("rejects JSONC text: comments and trailing commas are not JSON", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(manifestParser(["name"])('{\n  // comment\n  "name": "@beep/demo",\n}\n'));

      strictEqual(error._tag, "PackageJsonSyntaxError");
    })
  );

  it.effect("rejects a document that is not a JSON object", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(manifestParser(["name"])("[]"));

      strictEqual(error._tag, "PackageJsonSyntaxError");
    })
  );
});

describe("manifestDecoder", () => {
  it.effect("decodes a parsed value with the parser's verdict", () =>
    Effect.gen(function* () {
      const manifest = yield* manifestDecoder(["name", "scripts"])({ name: "@beep/demo", scripts: { check: "tsc" } });

      strictEqual(manifest.name, "@beep/demo");
      deepStrictEqual(manifest.scripts, { check: "tsc" });
    })
  );

  it.effect("fails when a field it reads is present in the wrong JSON shape", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(manifestDecoder(["name", "dependencies"])({ name: "a", dependencies: [] }));

      assertInstanceOf(error, DegradedManifestFieldError);
      deepStrictEqual(error.fields, ["dependencies"]);
    })
  );

  it.effect("rejects a value that is not a JSON object", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(manifestDecoder(["name"])([]));

      strictEqual(error._tag, "PackageDecodeError");
    })
  );
});
