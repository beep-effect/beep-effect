/**
 * Test-only access to corpus restoration internals.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Crash-recoverable writer claim used by subprocess lifecycle proofs.
 *
 * @category testing
 * @since 0.0.0
 */
export { restorationArchiveTesting, withRestorationWriterClaim } from "../internal/Restoration.ts";
export { restorationTransformationTesting } from "../internal/RestorationTransformations.ts";
