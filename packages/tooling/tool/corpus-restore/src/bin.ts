#!/usr/bin/env bun
/**
 * Entry point of the corpus restore CLI.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as A from "effect/Array";
import * as Layer from "effect/Layer";
import { corpusRestoreMain, corpusRestoreRunMainOptions } from "./CorpusRestore.main.ts";

BunRuntime.runMain(
  corpusRestoreMain({
    argv: A.drop(process.argv, 2),
    platform: Layer.mergeAll(BunServices.layer, BunCrypto.layer),
  }),
  corpusRestoreRunMainOptions
);
