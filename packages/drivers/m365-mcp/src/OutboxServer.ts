/**
 * Microsoft 365 outbox MCP stdio server wiring.
 *
 * **Details**
 *
 * It has its own Entra registration and runs on the driver's app-only lane for
 * one configured mailbox.
 *
 * @category layers
 * @since 0.0.0
 */

import { $M365McpId } from "@beep/identity/packages";
import { M365 } from "@beep/m365";
import { M365AppOnlyConfigInput } from "@beep/m365/M365.config";
import { sanitizedToolkit } from "@beep/mcp-kit";
import * as McpServer from "effect/ai/McpServer";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import { m365McpProtocols } from "./internal/McpProtocols.ts";
import { OutboxAttachmentPolicy, OutboxAttachmentSource } from "./OutboxAttachmentSource.ts";
import { OutboxAuditIds, OutboxAuditLog } from "./OutboxAuditLog.ts";
import { OutboxBasisReader } from "./OutboxBasisReader.ts";
import { makeOutboxToolkitHandlers, OutboxHandlerSettings } from "./OutboxHandlers.ts";
import { OutboxToolkit } from "./OutboxTools.ts";
import type { M365Error } from "@beep/m365";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { Stdio } from "effect/Stdio";
import type { OutboxAttachmentError } from "./OutboxAttachmentSource.ts";
import type { OutboxAuditError } from "./OutboxAuditLog.ts";
import type { OutboxConfig } from "./OutboxConfig.ts";

const $I = $M365McpId.create("OutboxServer");

/**
 * Configuration for the Microsoft 365 MCP server.
 *
 * **Example** (Creating server configuration)
 *
 * ```ts
 * import { M365McpServerConfig } from "@beep/m365-mcp"
 *
 * const config = M365McpServerConfig.make({ name: "beep-m365-outbox", version: "0.1.0" })
 * console.log(config.name)
 * // "beep-m365-outbox"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365McpServerConfig extends S.Opaque<M365McpServerConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.NonEmptyString.annotateKey({
      description: "Human-readable MCP server name advertised during stdio initialization.",
    }),
    version: S.NonEmptyString.annotateKey({
      description: "Protocol-facing version advertised to MCP clients.",
    }),
  }).pipe(
    $I.annoteSchema("M365McpServerConfig", {
      description: "Configuration for the MCP server identity advertised to clients.",
    })
  )
) {}

/**
 * Instructions the outbox host advertises through `server/discover`.
 *
 * **Example** (Reading the advertised instructions)
 *
 * ```ts
 * import { M365_OUTBOX_MCP_INSTRUCTIONS } from "@beep/m365-mcp/OutboxServer"
 *
 * console.log(M365_OUTBOX_MCP_INSTRUCTIONS.startsWith("Microsoft 365 outbox"))
 * // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const M365_OUTBOX_MCP_INSTRUCTIONS =
  "Microsoft 365 outbox for one configured mailbox: prepare a mail draft with attachments from local paths, prepare a reply, reply-all or forward draft from a message in the mailbox, read, correct or delete a draft, and create or update calendar events. A draft can be pinned to the calendar events and messages it was written from (basis on create_draft); get_draft reports whether they changed, and m365_outbox_check_drafts rechecks every open draft and marks a stale one with an Outlook category. Call check_drafts before preparing or reviewing outbox drafts. Automated sending is disabled: m365_outbox_send_draft checks the draft but refuses even a matching expectation with version-unbound, without calling Graph's send action. A person can review and send the draft in Outlook. Clients may open with an initialize handshake or call tools directly; both work.";

/**
 * Services the outbox handlers need: the driver, the attachment source, the
 * audit log and the basis reader.
 *
 * **Example** (Name the handler services)
 *
 * ```ts
 * import type { OutboxServices } from "@beep/m365-mcp/OutboxServer"
 * import type * as Layer from "effect/Layer";
 * const describe = (layer: Layer.Layer<OutboxServices>) => layer
 * console.log(describe)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export type OutboxServices = M365 | OutboxAttachmentSource | OutboxAuditLog | OutboxBasisReader;

/**
 * Registrations only: the sanitized outbox toolkit and its handlers for one
 * mailbox, with no transport attached.
 *
 * **Example** (Mounting the registrations without a transport)
 *
 * ```ts
 * import { OutboxHandlerSettings } from "@beep/m365-mcp/OutboxHandlers"
 * import { makeOutboxRegistrations } from "@beep/m365-mcp/OutboxServer"
 * import * as Layer from "effect/Layer";
 * const settings = OutboxHandlerSettings.make({ mailbox: "mailbox@example.test" })
 * console.log(Layer.isLayer(makeOutboxRegistrations(settings)))
 * // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeOutboxRegistrations = (
  settings: OutboxHandlerSettings
): Layer.Layer<never, never, OutboxServices | Digest.Digest> =>
  sanitizedToolkit(OutboxToolkit).pipe(Layer.provide(makeOutboxToolkitHandlers(settings)), Layer.orDie);

/**
 * Builds the outbox stdio MCP server layer.
 *
 * **Details**
 *
 * The host answers `2026-07-28` first (`server/discover`, no session) and
 * also the handshake-era versions `2025-11-25`, `2025-06-18`, `2025-03-26` and
 * `2024-11-05`, because Claude Code and Claude Desktop open every MCP server
 * with `initialize`. A host that lists only `2026-07-28` refuses that
 * handshake and the client reports the server as failed.
 *
 * **Example** (Building the outbox server layer)
 *
 * ```ts
 * import { M365McpServerConfig } from "@beep/m365-mcp"
 * import { OutboxHandlerSettings } from "@beep/m365-mcp/OutboxHandlers"
 * import { makeOutboxServerLayer } from "@beep/m365-mcp/OutboxServer"
 * import * as Layer from "effect/Layer";
 * const layer = makeOutboxServerLayer(
 *   M365McpServerConfig.make({ name: "beep-m365-outbox", version: "0.1.0" }),
 *   OutboxHandlerSettings.make({ mailbox: "mailbox@example.test" })
 * )
 * console.log(Layer.isLayer(layer))
 * // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeOutboxServerLayer: {
  (
    settings: OutboxHandlerSettings
  ): (config: M365McpServerConfig) => Layer.Layer<never, never, OutboxServices | Digest.Digest | Stdio>;
  (
    config: M365McpServerConfig,
    settings: OutboxHandlerSettings
  ): Layer.Layer<never, never, OutboxServices | Digest.Digest | Stdio>;
} = dual(
  2,
  (
    config: M365McpServerConfig,
    settings: OutboxHandlerSettings
  ): Layer.Layer<never, never, OutboxServices | Digest.Digest | Stdio> =>
    makeOutboxRegistrations(settings).pipe(
      Layer.provide(
        McpServer.layerStdio({
          name: config.name,
          version: config.version,
          instructions: M365_OUTBOX_MCP_INSTRUCTIONS,
          protocols: m365McpProtocols,
        })
      ),
      Layer.orDie
    )
);

/**
 * The handler settings a resolved outbox configuration implies.
 *
 * **Example** (Derive handler settings)
 *
 * ```ts
 * import { outboxHandlerSettings } from "@beep/m365-mcp/OutboxServer"
 *
 * console.log(typeof outboxHandlerSettings)
 * // "function"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const outboxHandlerSettings = (config: OutboxConfig): OutboxHandlerSettings =>
  OutboxHandlerSettings.make({
    mailbox: config.mailbox,
    maxAttachments: config.attachments.maxAttachments,
    maxMessageAttachmentBytes: config.attachments.maxMessageAttachmentBytes,
  });

/**
 * Builds the live services of the outbox from its configuration: the app-only
 * driver for the outbox registration, the attachment source, the audit log
 * and the basis reader bound to the configured mailbox.
 *
 * **Details**
 *
 * The layer fails when an attachment root cannot be enforced or the audit
 * directory cannot be created, so the server does not start in either case.
 *
 * **Example** (Building the live services)
 *
 * ```ts
 * import { makeOutboxLiveServices } from "@beep/m365-mcp/OutboxServer"
 *
 * console.log(typeof makeOutboxLiveServices)
 * // "function"
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeOutboxLiveServices = (
  config: OutboxConfig
): Layer.Layer<
  OutboxServices,
  M365Error | OutboxAttachmentError | OutboxAuditError,
  FileSystem.FileSystem | Path.Path | Digest.Digest | SecureRandom.SecureRandom
> =>
  Layer.mergeAll(
    OutboxBasisReader.layer(config.mailbox).pipe(
      Layer.provideMerge(M365.makeAppOnlyLiveLayer(M365AppOnlyConfigInput.make(config.appOnly)))
    ),
    OutboxAttachmentSource.layer(OutboxAttachmentPolicy.make(config.attachments)),
    OutboxAuditLog.layer(config.auditDirectory).pipe(Layer.provide(OutboxAuditIds.layer))
  );
