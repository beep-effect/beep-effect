import { CreatePackageIdentityRegistration } from "@beep/repo-cli/commands/CreatePackage/internal/IdentityRegistration";
import { removeRetiredPackageName } from "@beep/repo-cli/commands/CreatePackage/internal/RetiredNameRegistry";
import { TSMorphServiceLive } from "@beep/repo-utils";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { it } from "@beep/test-runner";
import { provideScopedLayer } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { withTempWorkingDirectory } from "./support/CommandTest.ts";

const registrationLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  TSMorphServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)))
);

const REGISTRY_FIXTURE = A.join(
  [
    'const composers = $I.compose("alpha", "target-pkg", "langextract");',
    'const extraComposers = $I.compose("gamma");',
    'export const $AlphaId: Identity.IdentityComposer<"@beep/alpha"> = /*#__PURE__*/ $I.create("alpha");',
    'export const $TargetPkgId: Identity.IdentityComposer<"@beep/target-pkg"> = /*#__PURE__*/ $I.create("target-pkg");',
    'export const $LangExtractId: Identity.IdentityComposer<"@beep/langextract"> = /*#__PURE__*/ $I.create("langextract");',
    'export const $GammaId: Identity.IdentityComposer<"@beep/gamma"> = /*#__PURE__*/ $I.create("gamma");',
    "const internalNote = buildInternalNote();",
    "export const registryHelpers = buildRegistryHelpers();",
    "",
  ],
  "\n"
);

const withRegistry = <A, E, R>(registry: string, use: Effect.Effect<A, E, R>) =>
  withTempWorkingDirectory(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString("bun.lock", "");
      yield* fs.writeFileString("tsconfig.json", '{ "compilerOptions": {} }\n');
      yield* fs.writeFileString("packages.ts", registry);
      return yield* use;
    })
  ).pipe(provideScopedLayer(registrationLayer));

const PREFIX_SIBLING_REGISTRY = A.join(
  [
    'const composers = $I.compose("courtlistener", "courtlistener-identity");',
    'export const $CourtlistenerId: Identity.IdentityComposer<"@beep/courtlistener"> = /*#__PURE__*/ $I.create("courtlistener");',
    'export const $CourtlistenerIdentityId: Identity.IdentityComposer<"@beep/courtlistener-identity"> = /*#__PURE__*/ $I.create("courtlistener-identity");',
    "",
  ],
  "\n"
);

describe("identity registration", () => {
  it.effect("needs a registration when only a prefix-sharing sibling export exists", () =>
    Effect.gen(function* () {
      const courtlistenerNeeded = CreatePackageIdentityRegistration.identityPackageRegistrationNeeded(
        ".",
        "packages.ts",
        "courtlistener"
      );
      const siblingOnly = A.join(
        [
          'const composers = $I.compose("courtlistener", "courtlistener-identity");',
          'export const $CourtlistenerIdentityId: Identity.IdentityComposer<"@beep/courtlistener-identity"> = /*#__PURE__*/ $I.create("courtlistener-identity");',
          "",
        ],
        "\n"
      );
      const withRegistry1 = yield* withRegistry(siblingOnly, courtlistenerNeeded);
      expect(withRegistry1).toBe(true);
      const withRegistry2 = yield* withRegistry(PREFIX_SIBLING_REGISTRY, courtlistenerNeeded);
      expect(withRegistry2).toBe(false);
    })
  );

  it("reads composer slugs across every compose group", () => {
    expect(CreatePackageIdentityRegistration.registeredIdentityComposerSlugs(REGISTRY_FIXTURE)).toEqual([
      "alpha",
      "gamma",
      "langextract",
      "target-pkg",
    ]);
  });

  it("reads export slugs including manual casing aliases", () => {
    expect(CreatePackageIdentityRegistration.registeredIdentityExportSlugs(REGISTRY_FIXTURE)).toEqual([
      "alpha",
      "gamma",
      "langextract",
      "target-pkg",
    ]);
  });

  it("ignores a typed leaf whose own statement lacks the export keyword", () => {
    const localLeaf =
      'const $BetaId: Identity.IdentityComposer<"@beep/beta"> = /*#__PURE__*/ $I.create("beta");\nexport { $BetaId };';
    const registry = A.join(
      [
        'const composers = $I.compose("alpha", "beta");',
        'export const $AlphaId: Identity.IdentityComposer<"@beep/alpha"> = /*#__PURE__*/ $I.create("alpha");',
        localLeaf,
        "",
      ],
      "\n"
    );
    expect(CreatePackageIdentityRegistration.registeredIdentityExportSlugs(registry)).toEqual(["alpha"]);
  });

  it("filters slugs missing a compose segment or dedicated export", () => {
    expect(
      CreatePackageIdentityRegistration.missingIdentityRegistrations(REGISTRY_FIXTURE, ["alpha", "ghost"])
    ).toEqual(["ghost"]);
  });

  it("matches dedicated exports case-insensitively through the accessor pattern", () => {
    const pattern = CreatePackageIdentityRegistration.accessorExportPattern("langextract");
    expect(pattern.test("export const $LangExtractId")).toBe(true);
    expect(pattern.test("export const $OtherId")).toBe(false);
  });

  it.layer(registrationLayer, { timeout: "30 seconds" })((it) => {
    it.effect("leaves a missing retirement registry absent", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped();
        const removed = yield* removeRetiredPackageName(root, "@beep/absent");
        expect(removed).toBe(false);
        const entries = yield* fs.readDirectory(root);
        expect(entries).toEqual([]);
      })
    );
    it.effect("fails to resolve the registry path when no identity workspace exists", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        yield* fs.writeFileString(path.join(root, "bun.lock"), "");
        yield* fs.writeFileString(
          path.join(root, "package.json"),
          '{ "name": "fixture", "private": true, "workspaces": [] }\n'
        );

        const exit = yield* Effect.exit(CreatePackageIdentityRegistration.resolveIdentityPackagesFilePath(root));
        expect(exit._tag).toBe("Failure");
      })
    );
  });
});
