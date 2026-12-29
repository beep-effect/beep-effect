import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import {
  BeepNextMdxConfig,
  BeepNextPwaConfig,
  composeNextConfig,
  DEFAULT_BEEP_SECURE_HEADERS,
  decodeBeepNextConfigEnv,
  defineBeepNextConfig,
  defineBeepNextConfigEnv,
  makeBeepNextBaseConfig,
  makeSecureHeaders,
  SecureHeader,
  SecureHeadersConfig,
  withSecureHeaders,
} from "../src/next/index.ts";
import type { NextConfig } from "next";

const decodeSecureHeadersConfigResult = S.decodeResult(SecureHeadersConfig);

const expectRoundTrip = <Schema extends S.Top & S.ConstraintEncoder<unknown> & S.ConstraintDecoder<unknown>>(
  schema: Schema,
  value: Schema["Type"]
) => {
  const encoded = Result.getOrThrow(S.encodeResult(schema)(value));
  const decoded = Result.getOrThrow(S.decodeUnknownResult(schema)(encoded));

  assertTrue(Equal.equals(decoded, value));
};

describe("Shared Next.js config preset", () => {
  it.effect(
    "decodes only the env toggles owned by the shared preset",
    Effect.fnUntraced(function* () {
      const env = yield* decodeBeepNextConfigEnv({
        ANALYZE: "1",
        NEXT_DISABLE_PWA: "0",
        OTHER_VALUE: "ignored",
      });

      expect(env).toEqual({
        ANALYZE: "1",
        NEXT_DISABLE_PWA: "0",
      });
      expect(Reflect.has(env, "OTHER_VALUE")).toBe(false);
    })
  );

  it("builds the current shared base config with additive app overrides", () => {
    const config = makeBeepNextBaseConfig({
      repoRoot: "/repo",
      allowedDevOrigins: ["oip-web.beep.localhost"],
      additionalPageExtensions: ["mdoc"],
      additionalTranspilePackages: ["@beep/shared-domain"],
      additionalOptimizePackageImports: ["@beep/ui"],
      next: {
        pageExtensions: ["tsx", "story.tsx"],
        transpilePackages: ["@beep/ui"],
        experimental: {
          optimizePackageImports: ["@mui/material"],
          useTypeScriptCli: true,
        },
      },
    });

    expect(config.allowedDevOrigins).toEqual(["oip-web.beep.localhost"]);
    expect(config.pageExtensions).toEqual(["ts", "tsx", "md", "mdx", "mdoc", "story.tsx"]);
    expect(config.transpilePackages).toEqual([
      "@beep/ui",
      "@beep/identity",
      "@beep/schema",
      "@beep/utils",
      "@beep/shared-domain",
    ]);
    expect(config.experimental?.optimizePackageImports).toContain("@base-ui/react");
    expect(config.experimental?.optimizePackageImports).toContain("@mui/material");
    expect(config.experimental?.useTypeScriptCli).toBe(true);
    expect(config.agentRules).toBe(false);
    expect(config.mcpServer).toBe(true);
    expect(config.turbopack?.root).toBe("/repo");
    expect(config.typescript?.tsconfigPath).toBe("tsconfig.next.json");
    expect(Object.getOwnPropertyNames(config.experimental ?? {})).not.toContain("pipe");
    expect(Object.getOwnPropertyNames(config.typescript ?? {})).not.toContain("pipe");
  });

  it("keeps omitted repo-owned list options byte-equivalent to explicit empty lists", () => {
    const omitted = makeBeepNextBaseConfig({
      repoRoot: "/repo",
      allowedDevOrigins: ["oip-web.beep.localhost"],
    });
    const explicitEmpty = makeBeepNextBaseConfig({
      repoRoot: "/repo",
      allowedDevOrigins: ["oip-web.beep.localhost"],
      additionalPageExtensions: [],
      additionalTranspilePackages: [],
      additionalOptimizePackageImports: [],
    });

    expect(omitted).toEqual(explicitEmpty);
  });

  it.effect("adds secure headers without invoking app headers during construction", () =>
    Effect.gen(function* () {
      let headersCalled = false;
      const config = defineBeepNextConfig({
        repoRoot: "/repo",
        allowedDevOrigins: ["oip-web.beep.localhost"],
        mdx: false,
        pwa: false,
        bundleAnalyzer: false,
        next: {
          headers() {
            headersCalled = true;
            return Promise.resolve([
              {
                source: "/custom",
                headers: [{ key: "X-App", value: "1" }],
              },
            ]);
          },
        },
      });

      expect(headersCalled).toBe(false);
      const headers = yield* Effect.promise(() => Promise.resolve(config.headers?.()));

      expect(headersCalled).toBe(true);
      expect(headers?.[0]?.source).toBe("/(.*)");
      expect(headers?.[0]?.headers).toContainEqual({
        key: "X-Content-Type-Options",
        value: "nosniff",
      });
      expect(headers?.[1]).toEqual({
        source: "/custom",
        headers: [{ key: "X-App", value: "1" }],
      });
    })
  );

  it("can disable every shared feature wrapper explicitly", () => {
    const config = defineBeepNextConfig({
      repoRoot: "/repo",
      allowedDevOrigins: ["oip-web.beep.localhost"],
      securityHeaders: false,
      mdx: false,
      pwa: false,
      bundleAnalyzer: false,
    });

    expect(config.headers).toBeUndefined();
    expect(config.webpack).toBeUndefined();
  });

  it("applies secure-header object defaults through the schema", () => {
    const config = Result.getOrThrow(decodeSecureHeadersConfigResult({}));

    expect(makeSecureHeaders(config)).toEqual(DEFAULT_BEEP_SECURE_HEADERS);
  });

  it.effect(
    "applies secure-header partial object defaults in direct helpers",
    Effect.fnUntraced(function* () {
      const additionalHeader = SecureHeader.make({ key: "X-Beep", value: "1" });
      const partialConfig = { additionalHeaders: [additionalHeader] };

      expect(makeSecureHeaders(partialConfig)).toEqual([...DEFAULT_BEEP_SECURE_HEADERS, additionalHeader]);

      const config = withSecureHeaders(partialConfig)({});
      const headers = yield* Effect.promise(() => Promise.resolve(config.headers?.()));

      expect(headers?.[0]?.source).toBe("/(.*)");
      expect(headers?.[0]?.headers).toEqual([...DEFAULT_BEEP_SECURE_HEADERS, additionalHeader]);
    })
  );

  it.prop(
    "BeepNextMdxConfig: round-trips defaulted shared feature schemas",
    [Arbitrary.schema(BeepNextMdxConfig)],
    ([value]) => {
      expectRoundTrip(BeepNextMdxConfig, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it.prop(
    "BeepNextPwaConfig: round-trips defaulted shared feature schemas",
    [Arbitrary.schema(BeepNextPwaConfig)],
    ([value]) => {
      expectRoundTrip(BeepNextPwaConfig, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it.prop(
    "SecureHeadersConfig: round-trips defaulted shared feature schemas",
    [Arbitrary.schema(SecureHeadersConfig)],
    ([value]) => {
      expectRoundTrip(SecureHeadersConfig, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it("composes plugin helpers in explicit left-to-right order", () => {
    let events: ReadonlyArray<string> = A.empty();
    const makePlugin =
      (name: string) =>
      (config: NextConfig): NextConfig => {
        events = A.append(events, name);
        return config;
      };

    const config = composeNextConfig({}, [makePlugin("mdx"), makePlugin("pwa"), makePlugin("analyzer")]);

    expect(config).toEqual({});
    expect(events).toEqual(["mdx", "pwa", "analyzer"]);
  });

  it("supports data-last composition for pipeline use", () => {
    const config = composeNextConfig([
      (current) => ({
        ...current,
        poweredByHeader: false,
      }),
    ])({ reactStrictMode: true });

    expect(config).toEqual({
      poweredByHeader: false,
      reactStrictMode: true,
    });
  });
});

describe("Next plugin defaults", () => {
  it("applies the default plugins and honors explicit options", () => {
    const base = { repoRoot: "/repo", allowedDevOrigins: ["oip-web.beep.localhost"] };
    expect(defineBeepNextConfig(base).webpack).toBeTypeOf("function");
    const config = defineBeepNextConfig({
      ...base,
      bundleAnalyzer: { enabled: false },
      mdx: { extension: /\.mdx$/ },
      pwa: { enabled: false },
      env: defineBeepNextConfigEnv({ ANALYZE: "1", NEXT_DISABLE_PWA: "0" }),
    });
    expect(config.webpack).toBeTypeOf("function");
    expect(config.pageExtensions).toContain("mdx");
  });

  it("keeps a custom header list without additional headers", () => {
    const headers = [SecureHeader.make({ key: "X-Frame-Options", value: "DENY" })];
    expect(makeSecureHeaders({ headers })).toEqual(headers);
  });
});
