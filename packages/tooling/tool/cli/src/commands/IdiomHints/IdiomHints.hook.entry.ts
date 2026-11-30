#!/usr/bin/env bun
/**
 * Dedicated Bun entrypoint for the combined idiom hints `PostToolUse` hook; avoids
 * loading the command tree so the hook stays cheap on every edit.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunStdio from "@effect/platform-bun/BunStdio";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import { idiomHintsHookMain } from "./IdiomHints.hook.ts";

BunRuntime.runMain(
  idiomHintsHookMain.pipe(Effect.provide([BunFileSystem.layer, BunStdio.layer, Digest.layerWebCrypto])),
  {
    disableErrorReporting: true,
  }
);
