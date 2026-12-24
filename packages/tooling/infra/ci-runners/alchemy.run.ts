import * as AWS from "@alchemy.run/aws";
import * as Alchemy from "alchemy";
import { program } from "./src/CiRunners.ts";
import { providers } from "./src/Providers.ts";

const state = AWS.state({
  backend: "s3",
  encryption: { sseAlgorithm: "aws:kms", bucketKeyEnabled: true, blockedEncryptionTypes: ["SSE-C"] },
});

/**
 * The self-hosted CI runner fleet, built beside the Pulumi
 * `beep-ci-runners/production` fleet under new names (D12). `prod` runs only
 * in CI (`CI=true`); every stage refuses another account and any name that
 * overlaps the live fleet.
 */
export default Alchemy.Stack("CiRunners", { providers, state }, program);
