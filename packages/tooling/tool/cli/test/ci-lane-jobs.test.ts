import {
  CI_LANE_DESCRIPTORS,
  CI_LANE_ID_VALUES,
  ciLaneDescriptor,
  HEAVY_CONTEXT_PREFIX,
} from "@beep/repo-cli/commands/Ci";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Order from "effect/Order";
import * as Str from "effect/String";

const LANES = [
  { lane: "build", contextName: "Heavy / Build", workflow: "heavy", required: false },
  { lane: "check", contextName: "Heavy / Check", workflow: "heavy", required: true },
  { lane: "codegen", contextName: "Codegen Drift", workflow: "check", required: true },
  { lane: "commitlint", contextName: "Commitlint", workflow: "check", required: true },
  {
    lane: "coverage",
    contextName: "Heavy / Coverage Regression",
    workflow: "check",
    required: false,
  },
  { lane: "docgen", contextName: "Heavy / Docgen", workflow: "heavy", required: true },
  { lane: "docs-policy", contextName: "Docs Policy", workflow: "check", required: false },
  { lane: "doctest", contextName: "Heavy / Doctest", workflow: "heavy", required: true },
  { lane: "fallow", contextName: "Fallow Advisory Envelopes", workflow: "check", required: false },
  { lane: "jsdoc-ratchet", contextName: "JSDoc Ratchet", workflow: "check", required: true },
  { lane: "lint", contextName: "Lint", workflow: "check", required: true },
  { lane: "lint-policy", contextName: "Heavy / Lint Policy", workflow: "heavy", required: false },
  { lane: "property", contextName: "Property Laws", workflow: "check", required: false },
  { lane: "repo-sanity", contextName: "Repo Sanity", workflow: "check", required: true },
  { lane: "sast", contextName: "SAST", workflow: "check", required: true },
  { lane: "secrets", contextName: "Secret Scanning", workflow: "check", required: true },
  { lane: "security", contextName: "Security", workflow: "check", required: true },
  {
    lane: "test-integration",
    contextName: "Heavy / Test Integration",
    workflow: "check",
    required: true,
  },
  { lane: "test-unit", contextName: "Test Unit", workflow: "check", required: true },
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
        return { lane, contextName, workflow, required };
      })
    ).toEqual(LANES);
  });

  it("reports every lane of the heavy workflow under the heavy prefix", () => {
    const heavy = A.filter(LANES, ({ workflow }) => workflow === "heavy");
    expect(A.every(heavy, ({ contextName }) => Str.startsWith(HEAVY_CONTEXT_PREFIX)(contextName))).toBe(true);
  });
});
