/**
 * App-owned bundle loading and long-lived MCP host resource composition.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { makePracticeKgServerLayer, PracticeKgMcpServerConfig } from "@beep/law-practice-server";
import { MatterWallLive } from "@beep/law-practice-server/MatterAuthority";
import { makePracticeKgHostResourcesLayer } from "@beep/law-practice-server/PracticeKgHost";
import * as Layer from "effect/Layer";
import { PRACTICE_KG_EXTENSION_VERSION } from "../Version.ts";
import type { PracticeKgBundleContext } from "@beep/law-practice-server";

/**
 * Compose the stdio server with app-owned PGlite and DuckDB resources and the
 * host's matter wall.
 *
 * **Example** (Compose the server)
 *
 * ```ts
 * import { makePracticeKgHostLayer } from "./Host.ts"
 * import type { PracticeKgBundleContext } from "@beep/law-practice-server"
 *
 * const compose = (context: PracticeKgBundleContext) => makePracticeKgHostLayer(context)
 * console.log(typeof compose)
 * ```
 *
 * @param context - Validated bundle paths and manifest metadata.
 * @category layers
 * @since 0.0.0
 */
export const makePracticeKgHostLayer = (context: PracticeKgBundleContext) =>
  makePracticeKgServerLayer(
    PracticeKgMcpServerConfig.make({
      name: "beep-practice-kg",
      version: PRACTICE_KG_EXTENSION_VERSION,
    })
  ).pipe(Layer.provide(Layer.merge(makePracticeKgHostResourcesLayer(context), MatterWallLive)));
