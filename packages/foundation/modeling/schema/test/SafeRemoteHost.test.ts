import { describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { assertAllowedRemoteHost, assertAllowedRemoteUrl, isBlockedRemoteHost } from "@beep/schema"
import { it } from "@beep/test-runner"

describe("SafeRemoteHost", () => {
  it("preserves unspecified, loopback, link-local and private address checks", () => {
    for (const host of ["0.0.0.0", "::", "[::1]", "[FE80::1]", "fc00::1", "fd00::1"]) {
      expect(isBlockedRemoteHost(host), host).toBe(true)
    }
    expect(isBlockedRemoteHost("2001:db8::1")).toBe(false)
  })

  it("classifies literal loopback, link-local, RFC1918/ULA, and metadata hosts", () => {
    expect(isBlockedRemoteHost("127.0.0.1")).toBe(true)
    expect(isBlockedRemoteHost("169.254.169.254")).toBe(true)
    expect(isBlockedRemoteHost("10.0.0.5")).toBe(true)
    expect(isBlockedRemoteHost("192.168.1.1")).toBe(true)
    expect(isBlockedRemoteHost("172.16.0.1")).toBe(true)
    expect(isBlockedRemoteHost("172.32.0.1")).toBe(false)
    expect(isBlockedRemoteHost("example.com")).toBe(false)
  })

  it.effect(
    "rejects a public hostname that resolves to an internal address when a resolver is supplied (CSF-006)",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        assertAllowedRemoteHost("internal.example.com", {
          resolve: () => Effect.succeed(["93.184.216.34", "169.254.169.254"])
        })
      )
      expect(exit._tag).toBe("Failure")
    })
  )

  it.effect(
    "allows a public hostname that resolves only to public addresses",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(
        assertAllowedRemoteHost("example.com", { resolve: () => Effect.succeed(["93.184.216.34"]) })
      )
      expect(exit._tag).toBe("Success")
    })
  )

  it.effect(
    "stays back-compatible: with no resolver only the literal host is classified",
    Effect.fnUntraced(function* () {
      const blocked = yield* Effect.exit(assertAllowedRemoteHost("169.254.169.254"))
      expect(blocked._tag).toBe("Failure")
      const allowed = yield* Effect.exit(assertAllowedRemoteHost("example.com"))
      expect(allowed._tag).toBe("Success")
    })
  )

  it("blocks fully-qualified trailing-dot forms of internal hosts", () => {
    expect(isBlockedRemoteHost("localhost.")).toBe(true)
    expect(isBlockedRemoteHost("LOCALHOST.")).toBe(true)
    expect(isBlockedRemoteHost("app.localhost.")).toBe(true)
    expect(isBlockedRemoteHost("example.com.")).toBe(false)
    expect(isBlockedRemoteHost("internal.example.com.", { allowlist: ["internal.example.com"] })).toBe(false)
  })

  it.effect(
    "rejects trailing-dot loopback URLs that keep the dot after WHATWG hostname parsing",
    Effect.fnUntraced(function* () {
      const bare = yield* Effect.exit(assertAllowedRemoteUrl("http://localhost./file"))
      const subdomain = yield* Effect.exit(assertAllowedRemoteUrl("http://api.localhost.:8080/file"))
      const publicHost = yield* Effect.exit(assertAllowedRemoteUrl("https://example.com./file"))
      expect(bare._tag).toBe("Failure")
      expect(subdomain._tag).toBe("Failure")
      expect(publicHost._tag).toBe("Success")
    })
  )

  it("blocks IPv4-mapped IPv6 RFC1918/loopback/link-local forms (CSF-SSRF mapped-v6 bypass)", () => {
    expect(isBlockedRemoteHost("::ffff:c0a8:101"), "192.168.1.1 in the hex form URL hostname parsing produces").toBe(
      true
    )
    expect(isBlockedRemoteHost("::ffff:a00:1"), "10.0.0.1").toBe(true)
    expect(isBlockedRemoteHost("::ffff:ac10:1"), "172.16.0.1").toBe(true)
    expect(isBlockedRemoteHost("::ffff:7f00:1"), "127.0.0.1").toBe(true)
    expect(isBlockedRemoteHost("::ffff:a9fe:a9fe"), "169.254.169.254").toBe(true)
    expect(isBlockedRemoteHost("[::ffff:c0a8:101]"), "bracketed 192.168.1.1").toBe(true)
    expect(isBlockedRemoteHost("::ffff:192.168.1.1"), "the dotted-suffix form, reachable for raw-host callers").toBe(
      true
    )
    expect(isBlockedRemoteHost("::ffff:10.0.0.1")).toBe(true)
    expect(isBlockedRemoteHost("::ffff:101:101"), "public 1.1.1.1 stays allowed").toBe(false)
    expect(isBlockedRemoteHost("::ffff:ac20:1"), "172.32.0.1 lies outside 172.16.0.0/12").toBe(false)
  })

  it.effect(
    "assertAllowedRemoteUrl blocks an IPv4-mapped IPv6 URL host (::ffff:c0a8:101 -> 192.168.1.1)",
    Effect.fnUntraced(function* () {
      const exit = yield* Effect.exit(assertAllowedRemoteUrl("http://[::ffff:c0a8:101]/file"))
      expect(exit._tag).toBe("Failure")
    })
  )

  it.effect(
    "assertAllowedRemoteUrl resolves the host and blocks names resolving to internal space",
    Effect.fnUntraced(function* () {
      const blocked = yield* Effect.exit(
        assertAllowedRemoteUrl("https://internal.example.com/x", {
          resolve: () => Effect.succeed(["10.0.0.5"])
        })
      )
      expect(blocked._tag).toBe("Failure")
      const allowed = yield* Effect.exit(
        assertAllowedRemoteUrl("https://example.com/x", { resolve: () => Effect.succeed(["93.184.216.34"]) })
      )
      expect(allowed._tag).toBe("Success")
    })
  )
})
