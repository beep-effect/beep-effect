import {
  CI_LANE_DESCRIPTORS,
  CI_LANE_ID_VALUES,
  ciLaneDescriptor,
  HEAVY_CONTEXT_PREFIX,
  isCiHeavyLane,
} from "@beep/repo-cli/commands/Ci";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Order from "effect/Order";
import * as Str from "effect/String";

const LANES = [
  { lane: "build", contextName: "Heavy / Build", workflow: "heavy", required: false, heavyRoute: true },
  { lane: "check", contextName: "Heavy / Check", workflow: "heavy", required: true, heavyRoute: true },
  { lane: "codegen", contextName: "Codegen Drift", workflow: "check", required: true, heavyRoute: false },
  { lane: "commitlint", contextName: "Commitlint", workflow: "check", required: true, heavyRoute: false },
  {
    lane: "coverage",
    contextName: "Heavy / Coverage Regression",
    workflow: "check",
    required: false,
    heavyRoute: false,
  },
  { lane: "docgen", contextName: "Heavy / Docgen", workflow: "heavy", required: true, heavyRoute: true },
  { lane: "docs-policy", contextName: "Docs Policy", workflow: "check", required: false, heavyRoute: false },
  { lane: "doctest", contextName: "Heavy / Doctest", workflow: "heavy", required: true, heavyRoute: true },
  { lane: "fallow", contextName: "Fallow Advisory Envelopes", workflow: "check", required: false, heavyRoute: false },
  { lane: "jsdoc-ratchet", contextName: "JSDoc Ratchet", workflow: "check", required: true, heavyRoute: false },
  { lane: "lint", contextName: "Lint", workflow: "check", required: true, heavyRoute: false },
  { lane: "lint-policy", contextName: "Heavy / Lint Policy", workflow: "heavy", required: false, heavyRoute: true },
  { lane: "property", contextName: "Property Laws", workflow: "check", required: false, heavyRoute: false },
  { lane: "repo-sanity", contextName: "Repo Sanity", workflow: "check", required: true, heavyRoute: false },
  { lane: "sast", contextName: "SAST", workflow: "check", required: true, heavyRoute: false },
  { lane: "secrets", contextName: "Secret Scanning", workflow: "check", required: true, heavyRoute: false },
  { lane: "security", contextName: "Security", workflow: "check", required: true, heavyRoute: false },
  {
    lane: "test-integration",
    contextName: "Heavy / Test Integration",
    workflow: "check",
    required: true,
    heavyRoute: false,
  },
  { lane: "test-unit", contextName: "Test Unit", workflow: "check", required: true, heavyRoute: false },
] as const;

const sorted = (names: ReadonlyArray<string>): ReadonlyArray<string> => A.sort(names, Order.String);

describe("CI lane map", () => {
  it("names each lane id in exactly one descriptor", () => {
    const laneDescriptorIds = A.filter(
      A.map(CI_LANE_DESCRIPTORS, (descriptor) => descriptor.id),
      (id) => A.contains(CI_LANE_ID_VALUES, id)
    );
    expect(sorted(laneDescriptorIds)).toEqual(sorted(CI_LANE_ID_VALUES));
  });

  it("gives every reporting job to one lane only", () => {
    const names = A.map(CI_LANE_ID_VALUES, (lane) => ciLaneDescriptor(lane).contextName);
    expect(A.dedupe(names)).toEqual(names);
  });

  it("keeps each lane's reporting job, workflow, required flag and heavy routing", () => {
    expect(A.length(LANES)).toBe(A.length(CI_LANE_ID_VALUES));
    expect(
      A.map(LANES, ({ lane }) => {
        const { contextName, required, workflow } = ciLaneDescriptor(lane);
        return { lane, contextName, workflow, required, heavyRoute: isCiHeavyLane(lane) };
      })
    ).toEqual(LANES);
  });

  it("reports every lane of the heavy workflow under the heavy prefix", () => {
    const heavy = A.filter(LANES, ({ heavyRoute }) => heavyRoute);
    expect(A.every(heavy, ({ contextName }) => Str.startsWith(HEAVY_CONTEXT_PREFIX)(contextName))).toBe(true);
  });
});
