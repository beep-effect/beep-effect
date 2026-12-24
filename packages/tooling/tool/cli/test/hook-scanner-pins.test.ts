import { A, Str } from "@beep/utils";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Toml from "effect/encoding/Toml";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { yamlAt } from "./support/WorkflowYaml.ts";

const readRepoFile = Effect.fn("HookScannerPinsTest.readRepoFile")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* path.fromFileUrl(new URL("../../../../../", import.meta.url));
  return yield* fs.readFileString(path.join(root, file));
});

const readToml = Effect.fn("HookScannerPinsTest.readToml")(function* (file: string) {
  const text = yield* readRepoFile(file);
  return Result.getOrThrow(Toml.parse(text));
});

const typosInstalls = (workflow: string): ReadonlyArray<string> =>
  A.map(A.fromIterable(Str.matchAll(/typos-cli@(\S+)/gu)(workflow)), ([, version = ""]) => version);

it.layer(NodeTestLayer, { timeout: "30 seconds" })("pre-commit scanner pins", (it) => {
  it.effect("pins typos to the version every hosted workflow installs", () =>
    Effect.gen(function* () {
      const mise = yield* readToml("mise.toml");
      const pin = yamlAt(mise, ["tools", "typos"]);
      for (const name of ["check", "fleet-lane-probe", "heavy"]) {
        const workflow = yield* readRepoFile(`.github/workflows/${name}.yml`);
        const installs = typosInstalls(workflow);
        expect(installs, `${name}.yml installs typos`).not.toEqual([]);
        expect(A.dedupe(installs), `${name}.yml matches mise.toml`).toEqual([pin]);
      }
    })
  );

  it.effect("pins gitleaks to the version named beside the hosted image digest", () =>
    Effect.gen(function* () {
      const mise = yield* readToml("mise.toml");
      const pin = yamlAt(mise, ["tools", "gitleaks"]);
      const workflow = yield* readRepoFile(".github/workflows/check.yml");
      expect(Str.includes(`# Pin v${pin}, `)(workflow)).toBe(true);
    })
  );

  it.effect("keeps typos out of the folders the graft CLI re-admits through .ignore", () =>
    Effect.gen(function* () {
      const typos = yield* readToml("_typos.toml");
      expect(yamlAt(typos, ["files", "extend-exclude"])).toEqual(expect.arrayContaining(["graft/**", ".graft/**"]));
    })
  );
});
