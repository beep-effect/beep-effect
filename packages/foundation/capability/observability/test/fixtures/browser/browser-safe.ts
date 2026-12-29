import { TelemetryTier } from "@beep/observability/catalog";

void TelemetryTier.literals;

type BrowserAllows<Key extends PropertyKey, Surface> = Key extends keyof Surface ? true : false;

const browserBoundary: [
  BrowserAllows<"Buffer", typeof globalThis>,
  BrowserAllows<"env", typeof process>,
  BrowserAllows<"readFileSync", typeof import("node:fs")>,
  BrowserAllows<"parse", typeof import("node:url")>
] = [false, false, false, false];

void browserBoundary;
