/**
 * Test utilities for CLIs built on `effect/cli`: drive core's prompts with a scripted terminal.
 *
 * **Details**
 *
 * A separate entrypoint so a CLI's runtime import graph never loads test code;
 * see the reachability test beside it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
export { type KeyInput, TestTerminal, type TestTerminalHandle } from "./TestTerminal.ts";
