import {
  LoggingConfig,
  PrettyLoggerConfig,
  RenderLogBannerOptions,
  renderLogBanner,
  statusClass,
  summarizeCause,
  summarizeExit,
} from "@beep/observability";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import type { ObservabilityCoreConfig } from "@beep/observability";

const coreConfig = {
  serviceName: "beep-web",
  serviceVersion: "0.0.0",
  environment: "test",
  minLogLevel: "Info",
} satisfies ObservabilityCoreConfig;

const loggingConfig = LoggingConfig.make({
  format: "pretty",
  minLogLevel: "Info",
});

void coreConfig;
void loggingConfig;
void PrettyLoggerConfig.make({ theme: "ocean", bannerMode: "all" });
void renderLogBanner(
  "Browser Safe",
  RenderLogBannerOptions.make({
    kind: "startup",
    pretty: PrettyLoggerConfig.make({ theme: "ocean", bannerMode: "all" }),
  })
);
void statusClass(200);
void summarizeCause(Cause.fail(new Error("fixture")));
void summarizeExit(Exit.succeed("ok"));
