/**
 * Microsoft 365 outbox Model Context Protocol stdio server.
 *
 * **Details**
 *
 * The server (`bin-outbox.ts`) prepares mail and writes calendar events for
 * one configured mailbox. Graph auth, transport, decoding, and redaction stay
 * in `@beep/m365`.
 *
 * **Example** (Build the outbox server layer)
 *
 * ```ts
 * import { M365McpServerConfig, makeOutboxServerLayer, OutboxHandlerSettings } from "@beep/m365-mcp"
 * import * as Layer from "effect/Layer"
 *
 * const layer = makeOutboxServerLayer(
 *   M365McpServerConfig.make({ name: "beep-m365-outbox", version: "0.1.0" }),
 *   OutboxHandlerSettings.make({ mailbox: "mailbox@example.test" })
 * )
 * console.log(Layer.isLayer(layer))
 * // true
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */
/**
 * Local attachment source of the outbox server.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./OutboxAttachmentSource.ts";
/**
 * Local audit log of the outbox server.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./OutboxAuditLog.ts";
/**
 * The basis of an outbox draft: pins, statuses and the pure comparison.
 *
 * @category guards
 * @since 0.0.0
 */
export * from "./OutboxBasis.ts";
/**
 * The reader that observes and rechecks a draft's pins.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./OutboxBasisReader.ts";
/**
 * Outbox server configuration.
 *
 * @category configuration
 * @since 0.0.0
 */
export * from "./OutboxConfig.ts";
/**
 * @category guards
 * @since 0.0.0
 */
export * from "./OutboxEventGuard.ts";
/**
 * @category handlers
 * @since 0.0.0
 */
export * from "./OutboxHandlers.ts";
/**
 * @category guards
 * @since 0.0.0
 */
export * from "./OutboxSendGuard.ts";
/**
 * Outbox server configuration and layer constructors.
 *
 * @category layers
 * @since 0.0.0
 */
export * from "./OutboxServer.ts";
/**
 * Summaries of a draft's stored attachments.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./OutboxStoredAttachments.ts";
/**
 * Schema-first outbox tool declarations.
 *
 * @category tools
 * @since 0.0.0
 */
export * from "./OutboxTools.ts";

/**
 * Package version, sent as the MCP `serverInfo.version`.
 *
 * **Details**
 *
 * Mirrors the `version` field of this package's `package.json`, which is the
 * source of truth; `test/Version.test.ts` guards the equality.
 *
 * **Example** (Log package version)
 *
 * ```ts
 * import { VERSION } from "@beep/m365-mcp"
 *
 * console.log(VERSION)
 * // "0.0.0"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const VERSION = "0.0.0";
