import { layerLocalLgtmServer, ServerObservabilityConfig } from "@beep/observability/server";

const serverConfig = ServerObservabilityConfig.make({
  serviceName: "beep-server",
  serviceVersion: "0.0.0",
  environment: "test",
  minLogLevel: "Info",
  otlpBaseUrl: "http://localhost:4318",
  otlpEnabled: true,
  otlpResourceAttributes: {},
  devtoolsEnabled: false,
  devtoolsUrl: "ws://localhost:34437",
  prometheusPrefix: "beep",
});

void layerLocalLgtmServer(serverConfig);
