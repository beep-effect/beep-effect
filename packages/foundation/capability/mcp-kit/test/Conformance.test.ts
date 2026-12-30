/**
 * The conformance port, run against the kit's own fixture host. Hosts flipped
 * to `2026-07-28` run the same suite through `@beep/mcp-kit/test/Conformance`.
 *
 * @since 0.0.0
 */
import { expect } from "@effect/vitest"
import * as SchemaAST from "effect/SchemaAST"

import { ApiKeyRequiredFailure } from "@beep/mcp-kit/ApiKeyRequired"
import { FieldTierName } from "@beep/mcp-kit/FieldTier"
import { McpCallerIdentity } from "@beep/mcp-kit/McpCaller"
import { SourceAuthGate } from "@beep/mcp-kit/SourceAuth"
import { FourHintAnnotations } from "@beep/mcp-kit/ToolAnnotations"
import { McpClientOptions } from "@beep/mcp-kit/client"
import { conformance2026 } from "@beep/mcp-kit/test/Conformance"
import { it } from "@beep/test-runner"

import manifest from "../package.json" with { type: "json" }
import { fixtureHost } from "./fixtures/FixtureHost.ts"

it("keeps the root resolvable and Vitest optional for hosts outside the conformance suite", () => {
  expect(manifest.publishConfig.exports["."]).toBe("./dist/index.js")
  expect(manifest.peerDependencies).toHaveProperty("@effect/vitest")
  expect(manifest.peerDependenciesMeta["@effect/vitest"].optional).toBe(true)
})

it("limits the conformance harness to its named workspace entry", () => {
  expect(manifest.exports["./test/Conformance"]).toBe("./src/test/Conformance.test-kit.ts")
  expect(manifest.publishConfig.exports["./test/Conformance"]).toBeNull()
  for (const entries of [manifest.exports, manifest.publishConfig.exports]) {
    expect(entries).not.toHaveProperty(["./*"])
    expect(entries["./internal/*"]).toBeNull()
    expect(entries["./test/*"]).toBeNull()
  }
})

it("preserves schema identities across all six MCP Kit identity consumers", () => {
  expect(SchemaAST.resolveIdentifier(ApiKeyRequiredFailure.ast)).toBe(
    "@beep/mcp-kit/ApiKeyRequired/ApiKeyRequiredFailure"
  )
  expect(SchemaAST.resolveIdentifier(FieldTierName.ast)).toBe("@beep/mcp-kit/FieldTier/FieldTierName")
  expect(SchemaAST.resolveIdentifier(McpCallerIdentity.ast)).toBe("@beep/mcp-kit/McpCaller/McpCallerIdentity")
  expect(SchemaAST.resolveIdentifier(SourceAuthGate.ast)).toBe("@beep/mcp-kit/SourceAuth/SourceAuthGate")
  expect(SchemaAST.resolveIdentifier(FourHintAnnotations.ast)).toBe("@beep/mcp-kit/ToolAnnotations/FourHintAnnotations")
  expect(SchemaAST.resolveIdentifier(McpClientOptions.ast)).toBe("@beep/mcp-kit/client/McpClientOptions")
})

conformance2026(fixtureHost)
