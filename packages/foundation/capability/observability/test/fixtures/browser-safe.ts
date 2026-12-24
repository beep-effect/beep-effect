import { statusClass, summarizeCause, summarizeExit } from "@beep/observability";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import type { ObservabilityCoreConfig } from "@beep/observability";

const coreConfig = {
  serviceName: "beep-web",
  serviceVersion: "0.0.0",
  environment: "test",
  minLogLevel: "Info",
} satisfies ObservabilityCoreConfig;

void coreConfig;
void statusClass(200);
void summarizeCause(Cause.fail(new Error("fixture")));
void summarizeExit(Exit.succeed("ok"));
