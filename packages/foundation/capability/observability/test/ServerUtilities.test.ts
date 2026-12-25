import { layerLocalLgtmServer, ServerObservabilityConfig } from "@beep/observability/server";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Layer from "effect/Layer";

describe("ServerUtilities", () => {
  it("builds the local LGTM layer when optional layer options are omitted", () => {
    const config = ServerObservabilityConfig.make({
      devtoolsEnabled: false,
      devtoolsUrl: "ws://localhost:34437",
      environment: "test",
      minLogLevel: "Info",
      otlpBaseUrl: "http://127.0.0.1:4318",
      otlpEnabled: false,
      otlpResourceAttributes: {},
      prometheusPrefix: "test",
      serviceName: "test-service",
      serviceVersion: "0.0.0",
    });

    expect(Layer.isLayer(layerLocalLgtmServer(config))).toBe(true);
  });
});
