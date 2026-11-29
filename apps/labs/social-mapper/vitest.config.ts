import { defineConfig, mergeConfig } from "vitest/config";
import { appSourceAlias } from "../../../vite.shared.ts";
import shared from "../../../vitest.shared.ts";

export default mergeConfig(shared, defineConfig({ resolve: { alias: appSourceAlias(import.meta.url) } }));
