#!/usr/bin/env bun
/**
 * Dedicated Bun entrypoint for the push guard's `PreToolUse` hook on Bash;
 * avoids loading the command tree so a Bash call that names `git` and `push`
 * stays cheap. `bun run beep git guard` runs the same program.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { pushGuardMain } from "./PushGuard.ts";

BunRuntime.runMain(pushGuardMain.pipe(Effect.provide(Git.layer.pipe(Layer.provideMerge(BunServices.layer)))), {
  disableErrorReporting: true,
});
