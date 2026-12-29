import { decodeJsoncText, decodeTomlTextWith, decodeYamlTextWith } from "@beep/repo-cli-kit/schema/TextCodec";
import { describe, it } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const Workflow = S.Struct({ name: S.String, on: S.Array(S.String) });
const CodexConfig = S.Struct({ model: S.String, features: S.Struct({ web_search: S.Boolean }) });
const decodeWorkflow = decodeYamlTextWith(S.decodeUnknownEffect(Workflow));
const decodeCodexConfig = decodeTomlTextWith(S.decodeUnknownEffect(CodexConfig));

describe("TextCodec", () => {
  it.effect("accepts comments and trailing commas and omits source text from syntax errors", () =>
    Effect.gen(function* () {
      const decode = decodeJsoncText(Workflow);
      const parsed = yield* decode('{ /* test */ "name":"ci", "on":["push",], }');
      deepStrictEqual(parsed, { name: "ci", on: ["push"] });
      const error = yield* Effect.flip(decode('{"private-marker": }'));
      assertTrue(Str.includes("line 1")(error.message));
      assertTrue(!Str.includes("private-marker")(error.message));
    })
  );

  it.effect("decodes YAML text into the target schema", () =>
    Effect.gen(function* () {
      const decodedWorkflow = yield* decodeWorkflow("name: ci\non:\n  - push\n  - pull_request\n");
      deepStrictEqual(decodedWorkflow, {
        name: "ci",
        on: ["push", "pull_request"],
      });
    })
  );

  it.effect("decodes TOML text into the target schema", () =>
    Effect.gen(function* () {
      const decodedCodexConfig = yield* decodeCodexConfig('model = "o3"\n\n[features]\nweb_search = true\n');
      deepStrictEqual(decodedCodexConfig, {
        model: "o3",
        features: { web_search: true },
      });
    })
  );

  it.effect("reports malformed YAML as a schema error", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(decodeWorkflow("name: [ci"));
      error.pipe(S.isSchemaError, assertTrue);
      assertTrue(Str.includes("Invalid YAML input")(error.message));
    })
  );

  it.effect("reports malformed TOML as a schema error", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(decodeCodexConfig('model = "o3'));
      error.pipe(S.isSchemaError, assertTrue);
      assertTrue(Str.includes("Invalid TOML input")(error.message));
    })
  );

  it.effect("reports a parsed value that misses the target schema", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(decodeWorkflow("name: ci\n"));
      error.pipe(S.isSchemaError, assertTrue);
    })
  );
});
