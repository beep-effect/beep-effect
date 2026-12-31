/**
 * Test fixture for `McpServerClient`.
 *
 * `McpServer.McpServer.layer` is typed as providing `McpServer | McpServerClient`,
 * but it only builds `McpServer` — so any test that drives `server.callTool`
 * directly (rather than through a transport, whose middleware provides the
 * caller per request) dies with `Service not found` unless it supplies its own.
 */

import { McpServerClient } from "effect/ai/McpSchema";
import * as Layer from "effect/Layer";

import { fixtureDefect } from "@beep/test-runner/Fixture";

const fixtureClientInfo = { name: "mcp-kit-test-client", version: "0.0.0" };

/**
 * Build a stub caller identity for `clientId`.
 */
export const makeStubMcpClient = (clientId: number) =>
  McpServerClient.of({
    clientId,
    protocolVersion: "2025-06-18",
    clientCapabilities: {},
    clientInfo: fixtureClientInfo,
    getClient: fixtureDefect("the fixture client is never dereferenced"),
    initializePayload: {
      capabilities: {},
      clientInfo: fixtureClientInfo,
      protocolVersion: "2025-06-18",
    },
  });

/**
 * Layer supplying the default stub caller, for suites that only need
 * `callTool` to dispatch rather than to assert on a specific caller identity.
 */
export const StubMcpClientLayer = Layer.succeed(McpServerClient, makeStubMcpClient(1));
