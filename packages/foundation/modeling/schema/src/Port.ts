/**
 * Branded schema for transport-layer port numbers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import { $SchemaId } from "./internal/SchemaId.ts";

const $I = $SchemaId.create("Port");

const portMinimum = 1;
const portMaximum = 65_535;

const PortRange = S.isBetween(
  {
    minimum: portMinimum,
    maximum: portMaximum,
  },
  $I.annote("PortRangeCheck", {
    title: "Port Range",
    description: "A transport-layer port number in the inclusive range 1 through 65535.",
    expected: "a transport protocol port number",
    message: "Expected a valid transport port number between 1 and 65535",
  })
);

/**
 * Branded schema for usable transport-layer port numbers.
 *
 * **Details**
 *
 * Transport protocols use 16-bit port-number spaces, but this schema excludes
 * port `0` because it is reserved in the IANA TCP/UDP registry and commonly
 * used by local APIs as an allocation sentinel rather than a service port.
 *
 * **Example** (Decode HTTPS port number)
 *
 * ```ts import.meta.vitest name="Decode HTTPS port number"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 * import { Port } from "@beep/schema/Port"
 *
 * const port = await Effect.runPromise(S.decodeUnknownEffect(Port)(443))
 * port // => 443
 * ```
 *
 * @invariant Port values are integers from 1 through 65535.
 * @category validation
 * @since 0.0.0
 */
export const Port = S.Int.check(PortRange).pipe(
  S.brand("Port"),
  $I.annoteSchema("Port", {
    description: "A branded transport-layer port number in the inclusive range 1 through 65535.",
  })
);

/**
 * Type-level value inferred from {@link Port}.
 *
 * **Example** (Narrow unknown to Port)
 *
 * ```ts import.meta.vitest name="Narrow unknown to Port"
 * import * as S from "effect/Schema"
 * import { Port } from "@beep/schema/Port"
 * import type { Port as PortValue } from "@beep/schema/Port"
 *
 * const input: unknown = 5432
 * if (S.is(Port)(input)) {
 *   const port: PortValue = input
 *   port // => 5432
 * }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type Port = typeof Port.Type;
