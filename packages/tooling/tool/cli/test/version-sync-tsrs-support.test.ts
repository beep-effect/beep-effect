import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  CategorySelectionServiceLive,
  EffectCatalogState,
  EffectTsgoTsrsSupport,
  effectTsgoUpstreamUrl,
  fetchEffectTsgoTsrsSupport,
  NetworkUnavailableError,
  ResolverService,
  ResolverServiceLive,
  resolveEffectCatalog,
  supportedTsrsTarget,
  tsrsSupportDrift,
  UpdateApplierService,
  UpdateApplierServiceLive,
  VersionDriftItem,
  VersionSyncOptions,
  withEffectTsgoTsrsSupport,
} from "@beep/repo-cli/test/VersionSync";
import { FsUtilsLive } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe } from "@effect/vitest";
import { assertInstanceOf, assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { identity } from "effect/Function";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const encodePrettyJson = S.encodeUnknownResult(S.fromJsonString(S.Unknown, { space: 2 }));
const jsonText = (value: unknown): string => Result.getOrThrowWith(encodePrettyJson(value), identity);

const PlatformLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);

const TestLayer = Layer.mergeAll(
  PlatformLayer,
  UpdateApplierServiceLive,
  CategorySelectionServiceLive,
  ResolverServiceLive,
  FsUtilsLive.pipe(Layer.provide(PlatformLayer))
);

const TSRS_8 = "7.1.0-beta.tsrs8";
const TSRS_9 = "7.1.0-beta.tsrs9";

const support0744 = EffectTsgoTsrsSupport.make({
  tsgoVersion: "0.74.4",
  versions: ["7.1.0-beta.tsrs2", "7.1.0-beta.tsrs4", TSRS_8],
  latest: O.some(TSRS_8),
});

const upstreamManifest0744 = {
  tags: { typescript: { latest: "7.0.2" }, tsrs: { latest: TSRS_8 } },
  components: {
    typescript: { "7.0.2": { gitHead: "2bd066d" } },
    tsrs: {
      "7.1.0-beta.tsrs2": { gitHead: "b12862d" },
      "7.1.0-beta.tsrs4": { gitHead: "fd57202" },
      [TSRS_8]: { gitHead: "48b14f3" },
    },
  },
};

const upstreamClient = (manifests: Readonly<Record<string, unknown>>, requested: Array<string>) =>
  HttpClient.make((request) => {
    requested[requested.length] = request.url;
    const manifest = A.findFirst(R.toEntries(manifests), ([version]) => request.url === effectTsgoUpstreamUrl(version));
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        O.match(manifest, {
          onNone: () => new Response("404: Not Found", { status: 404 }),
          onSome: ([, body]) =>
            new Response(jsonText(body), { status: 200, headers: { "content-type": "text/plain" } }),
        })
      )
    );
  });

const unreachableClient = HttpClient.make(() => Effect.die("version-sync made a network request it should not make"));

const writeManifest = Effect.fn(function* (catalog: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmpDir = yield* fs.makeTempDirectoryScoped();
  const packageJsonPath = path.join(tmpDir, "package.json");
  const text = `${jsonText({ name: "@beep/test-root", catalog })}\n`;
  yield* fs.writeFileString(packageJsonPath, text);
  return { tmpDir, packageJsonPath, text };
});

const toolchainCatalog = (tsrs: string) => ({
  effect: "4.2.0",
  "@effect/vitest": "4.2.0",
  "@effect/tsgo": "0.74.4",
  tsrs,
});

describe("supportedTsrsTarget", () => {
  it("prefers the release's latest tag", () => {
    assertSome(supportedTsrsTarget(support0744), TSRS_8);
  });

  it("falls back to the last listed version when latest is not in the list", () => {
    const support = EffectTsgoTsrsSupport.make({ ...support0744, latest: O.some(TSRS_9) });
    assertSome(supportedTsrsTarget(support), TSRS_8);
    assertSome(supportedTsrsTarget(EffectTsgoTsrsSupport.make({ ...support0744, latest: O.none() })), TSRS_8);
  });

  it("has no target when the release lists no tsrs version", () => {
    assertNone(
      supportedTsrsTarget(EffectTsgoTsrsSupport.make({ tsgoVersion: "0.1.0", versions: [], latest: O.none() }))
    );
  });
});

describe("tsrsSupportDrift", () => {
  it("leaves a supported tsrs alone", () => {
    assertNone(tsrsSupportDrift(TSRS_8, support0744));
    assertNone(tsrsSupportDrift(`^${TSRS_8}`, support0744));
  });

  it("moves an unsupported tsrs to the supported target and keeps its range prefix", () => {
    assertSome(
      tsrsSupportDrift(TSRS_9, support0744),
      VersionDriftItem.make({
        file: "package.json",
        field: "catalog.tsrs",
        current: TSRS_9,
        expected: TSRS_8,
        line: O.none(),
      })
    );
    strictEqual(O.getOrThrow(tsrsSupportDrift(`~${TSRS_9}`, support0744)).expected, `~${TSRS_8}`);
  });
});

it("builds the raw upstream.json URL of a release tag", () => {
  strictEqual(
    effectTsgoUpstreamUrl("0.74.4"),
    "https://raw.githubusercontent.com/Effect-TS/tsgo/%40effect%2Ftsgo%400.74.4/_packages/tsgo/upstream.json"
  );
});

it.layer(TestLayer, { timeout: "30 seconds" })("VersionSync tsrs support", (it) => {
  it.effect(
    "decodes the release's supported tsrs versions in upstream order",
    Effect.fn(function* () {
      const requested: Array<string> = [];
      const support = yield* fetchEffectTsgoTsrsSupport("0.74.4").pipe(
        Effect.provideService(HttpClient.HttpClient, upstreamClient({ "0.74.4": upstreamManifest0744 }, requested))
      );
      deepStrictEqual(support, support0744);
      deepStrictEqual(requested, [effectTsgoUpstreamUrl("0.74.4")]);
    })
  );

  it.effect(
    "fails with NetworkUnavailableError for an unknown release",
    Effect.fn(function* () {
      const error = yield* Effect.flip(
        fetchEffectTsgoTsrsSupport("9.9.9").pipe(Effect.provideService(HttpClient.HttpClient, upstreamClient({}, [])))
      );
      assertInstanceOf(error, NetworkUnavailableError);
    })
  );

  it.effect(
    "reads the catalog @effect/tsgo and tsrs entries",
    Effect.fn(function* () {
      const { tmpDir } = yield* writeManifest(toolchainCatalog(TSRS_9));
      const state = yield* resolveEffectCatalog(tmpDir);
      assertSome(state.tsgoSpecifier, "0.74.4");
      assertSome(state.tsrsSpecifier, TSRS_9);
      assertNone(state.tsrsSupport);
    })
  );

  it.effect(
    "makes no lookup offline or without both catalog entries",
    Effect.fn(function* () {
      const withBoth = EffectCatalogState.make({ tsgoSpecifier: O.some("0.74.4"), tsrsSpecifier: O.some(TSRS_9) });
      const withoutTsrs = EffectCatalogState.make({ tsgoSpecifier: O.some("0.74.4") });
      const offline = yield* withEffectTsgoTsrsSupport(withBoth, true).pipe(
        Effect.provideService(HttpClient.HttpClient, unreachableClient)
      );
      const partial = yield* withEffectTsgoTsrsSupport(withoutTsrs, false).pipe(
        Effect.provideService(HttpClient.HttpClient, unreachableClient)
      );
      assertNone(offline.tsrsSupport);
      assertNone(partial.tsrsSupport);
    })
  );

  it.effect(
    "reports no tsrs drift when the lookup fails",
    Effect.fn(function* () {
      const { tmpDir } = yield* writeManifest(toolchainCatalog(TSRS_9));
      const resolver = yield* ResolverService;
      const resolution = yield* resolver
        .resolve(tmpDir, VersionSyncOptions.cases.check.make({ effectOnly: true }))
        .pipe(Effect.provideService(HttpClient.HttpClient, upstreamClient({}, [])));
      deepStrictEqual(
        A.map(resolution.report.categories, (category) => category.status),
        ["ok"]
      );
    })
  );

  it.effect(
    "writes an unsupported tsrs back to the supported target and then reports no drift",
    Effect.fn(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { tmpDir, packageJsonPath, text } = yield* writeManifest(toolchainCatalog(TSRS_9));
      const client = upstreamClient({ "0.74.4": upstreamManifest0744 }, []);
      const resolver = yield* ResolverService;
      const updater = yield* UpdateApplierService;
      const options = VersionSyncOptions.cases.write.make({ effectOnly: true });

      const resolution = yield* resolver
        .resolve(tmpDir, options)
        .pipe(Effect.provideService(HttpClient.HttpClient, client));
      strictEqual(resolution.report.hasDrift, true);
      const changedFiles = yield* updater.apply(tmpDir, resolution);
      const written = yield* fs.readFileString(packageJsonPath);
      strictEqual(changedFiles, 1);
      strictEqual(written, Str.replace(`"tsrs": "${TSRS_9}"`, `"tsrs": "${TSRS_8}"`)(text));

      const rerun = yield* resolver.resolve(tmpDir, options).pipe(Effect.provideService(HttpClient.HttpClient, client));
      deepStrictEqual(
        A.map(rerun.report.categories, (category) => category.status),
        ["ok"]
      );
    })
  );
});
