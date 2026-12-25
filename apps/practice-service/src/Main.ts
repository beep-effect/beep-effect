/**
 * The practice service command line over its live wiring.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { makeCommand } from "./Commands.ts";
import { liveWiring } from "./Wiring.ts";

/**
 * The whole program: parse the command line and run the chosen command. Logs
 * go to standard error, so standard output carries only the JSON lines the
 * commands print.
 *
 * **Example** (Reference the entry program)
 *
 * ```ts
 * import { main } from "@/Main"
 *
 * console.log(main)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const main = Layer.effectDiscard(Command.run(makeCommand(liveWiring), { version: "0.0.0" })).pipe(
  Layer.provide(Layer.merge(BunServices.layer, BunCrypto.layer)),
  Layer.provide(Layer.succeed(Logger.LogToStderr, true)),
  Layer.build,
  Effect.scoped
);
