/**
 * The conformance port, run against the kit's own fixture host. Hosts flipped
 * to `2026-07-28` run the same suite through `@beep/mcp-kit/test/Conformance`.
 *
 * @since 0.0.0
 */
import { expect } from "@effect/vitest"

import { conformance2026 } from "@beep/mcp-kit/test/Conformance"
import { it } from "@beep/test-runner"

import manifest from "../package.json" with { type: "json" }
import { fixtureHost } from "./fixtures/FixtureHost.ts"

it("keeps the root resolvable and Vitest optional for hosts outside the conformance suite", () => {
  expect(manifest.publishConfig.exports["."]).toBe("./dist/index.js")
  expect(manifest.peerDependencies).toHaveProperty("@effect/vitest")
  expect(manifest.peerDependenciesMeta["@effect/vitest"].optional).toBe(true)
})

conformance2026(fixtureHost)
