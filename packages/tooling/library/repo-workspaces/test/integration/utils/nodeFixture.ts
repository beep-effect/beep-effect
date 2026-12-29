/**
 * The Node platform services the real-filesystem integration suite runs on.
 *
 * @packageDocumentation
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import type * as Layer from "effect/Layer";

/**
 * The host platform the integration suite runs on.
 *
 * It reads the real checkout, so it needs the host's `FileSystem` and `Path`
 * rather than a virtual volume. Naming the layer once here keeps a single
 * platform provenance point for the whole integration directory; the unit
 * suites stay on `@beep/test-runner/MemoryFileSystem`.
 */
export const nodeHost: Layer.Layer<NodeServices.NodeServices> = NodeServices.layer;
