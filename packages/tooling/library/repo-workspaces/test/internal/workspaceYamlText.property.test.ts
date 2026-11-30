import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { RegistrySettings, scratchWorkspaceYaml } from "@beep/repo-workspaces/internal/configDependencyFetch";
import { workspaceYamlText } from "@beep/repo-workspaces/internal/workspaceYamlText";
import { Yaml } from "@beep/yaml";
import { assert, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow, identity } from "effect/Function";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(200) };

const PrintableText = S.String.check(S.isPattern(/^[^\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]*$/u));
const printable = Arbitrary.schema(PrintableText);

const jsonQuoted = flow(S.encodeResult(S.fromJsonString(S.String)), Result.getOrThrowWith(identity));

const templateOverrides = (specs: Readonly<Record<string, string>>): string =>
  R.isEmptyRecord(specs)
    ? "minimumReleaseAge: 0\noverrides: {}\n"
    : `minimumReleaseAge: 0\noverrides:\n${A.join(
        A.map(R.toEntries(specs), ([name, spec]) => `  ${jsonQuoted(name)}: ${jsonQuoted(spec)}`),
        "\n"
      )}\n`;

const templateScratch = (name: string, version: string, registry: string, scope: string, url: string): string =>
  A.join(
    [
      "configDependencies:",
      `  ${jsonQuoted(name)}: ${jsonQuoted(version)}`,
      `registry: ${jsonQuoted(registry)}`,
      "registries:",
      `  ${jsonQuoted(scope)}: ${jsonQuoted(url)}`,
      "",
    ],
    "\n"
  );

it.effect.prop(
  "the engine writes the overrides workspace file byte for byte like the JSON-quoted template it replaced",
  [printable, printable, printable, printable],
  ([nameA, specA, nameB, specB]) =>
    Effect.gen(function* () {
      for (const specs of [{}, { [nameA]: specA }, { [nameA]: specA, [nameB]: specB }]) {
        const written = yield* workspaceYamlText([
          ["minimumReleaseAge", 0],
          ["overrides", specs],
        ]);
        assert.strictEqual(written, templateOverrides(specs));
        const parsed = yield* Yaml.parse(written);
        assert.deepStrictEqual(parsed, { minimumReleaseAge: 0, overrides: specs });
      }
    }),
  runs
);

it.effect.prop(
  "the engine writes the scratch config-dependency workspace file byte for byte like the template it replaced",
  [printable, printable, printable, printable, printable],
  ([name, version, registry, scope, url]) =>
    Effect.gen(function* () {
      const written = yield* scratchWorkspaceYaml(
        name,
        version,
        RegistrySettings.make({ registry, registries: { [scope]: url } })
      );
      assert.strictEqual(written, templateScratch(name, version, registry, scope, url));
    }),
  runs
);

it.effect("real package specs keep the bytes the pnpm consumer and scratch workspace files were written with", () =>
  Effect.gen(function* () {
    const overrides = yield* workspaceYamlText([
      ["minimumReleaseAge", 0],
      ["overrides", { "@beep/utils": "file:/tmp/beep-utils-0.0.0.tgz", effect: "file:/tmp/effect-4.1.7.tgz" }],
    ]);
    assert.strictEqual(
      overrides,
      'minimumReleaseAge: 0\noverrides:\n  "@beep/utils": "file:/tmp/beep-utils-0.0.0.tgz"\n  "effect": "file:/tmp/effect-4.1.7.tgz"\n'
    );
    const scratch = yield* scratchWorkspaceYaml(
      "@pnpm/plugin-better-defaults",
      "0.2.1+sha512-abc/def==",
      RegistrySettings.make({
        registry: "https://registry.npmjs.org/",
        registries: { "@beep": "https://npm.pkg.github.com/" },
      })
    );
    assert.strictEqual(
      scratch,
      'configDependencies:\n  "@pnpm/plugin-better-defaults": "0.2.1+sha512-abc/def=="\nregistry: "https://registry.npmjs.org/"\nregistries:\n  "@beep": "https://npm.pkg.github.com/"\n'
    );
  })
);
