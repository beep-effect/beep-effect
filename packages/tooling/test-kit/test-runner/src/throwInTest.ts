/**
 * The one `throw` a test writes.
 *
 * **Details**
 *
 * A test double sometimes has to fail the way the code it stands for does: a renderer that throws, a `statSync` that
 * fails, a Proxy trap that refuses, a callback that throws a value that is no `Error`. Such a double calls
 * {@link throwInTest} with what the platform throws, so no test writes the statement itself. A test that only needs
 * to stop, such as a guard on its own fixture, calls the test runner's own failure (`expect.unreachable`) instead.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Throws `thrown`, as the platform a test double stands for would. Only a test calls it.
 *
 * **Example** (A renderer double that fails as the real one does)
 *
 * ```ts
 * import { throwInTest } from "@beep/test-runner/throwInTest"
 *
 * const failingRenderer = (): string => throwInTest(new Error("renderer failed"))
 *
 * console.log(typeof failingRenderer) // "function"
 * ```
 *
 * @param thrown - What the platform would throw: an `Error`, or any other value.
 * @category testing
 * @since 0.0.0
 */
export const throwInTest = (thrown: unknown): never => {
  throw thrown;
};
