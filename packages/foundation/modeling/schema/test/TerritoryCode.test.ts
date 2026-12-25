import { ContinentCode, ContinentCodeFromName, ContinentName, ContinentNameFromCode } from "@beep/schema/ContinentCode";
import { CountryName } from "@beep/schema/CountryName";
import { TerritoryName } from "@beep/schema/TerritoryCode";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const decodeContinentCode = S.decodeUnknownEffect(ContinentCode);
const decodeContinentCodeFromName = S.decodeUnknownEffect(ContinentCodeFromName);
const decodeContinentName = S.decodeUnknownEffect(ContinentName);
const decodeContinentNameFromCode = S.decodeUnknownEffect(ContinentNameFromCode);
const decodeCountryName = S.decodeUnknownEffect(CountryName);
const decodeTerritoryName = S.decodeUnknownEffect(TerritoryName);
const encodeContinentCodeFromName = S.encodeEffect(ContinentCodeFromName);
const encodeContinentNameFromCode = S.encodeEffect(ContinentNameFromCode);

describe("TerritoryName", () => {
  it.effect(
    "decodes CLDR territory names and aliases them for country-facing callers",
    Effect.fnUntraced(function* () {
      const decodedTerritoryName = yield* decodeTerritoryName("United States");
      expect(decodedTerritoryName).toBe("United States");
      expect(TerritoryName.literals).toContain("United Kingdom");
      const decodedCountryName = yield* decodeCountryName("United States");
      expect(decodedCountryName).toBe("United States");
    })
  );
});

describe("ContinentCode", () => {
  it.effect(
    "decodes CLDR top-level containment codes and names",
    Effect.fnUntraced(function* () {
      const decodedContinentCode = yield* decodeContinentCode("019");
      expect(decodedContinentCode).toBe("019");
      const decodedContinentName = yield* decodeContinentName("Americas");
      expect(decodedContinentName).toBe("Americas");
      expect(ContinentCode.literals).toContain("150");
      expect(ContinentName.literals).toContain("Europe");
    })
  );

  it.effect(
    "maps continent codes and names in both directions",
    Effect.fnUntraced(function* () {
      const decodedContinentNameFromCode = yield* decodeContinentNameFromCode("019");
      expect(decodedContinentNameFromCode).toBe("Americas");
      const encodedContinentNameFromCode = yield* encodeContinentNameFromCode("Americas");
      expect(encodedContinentNameFromCode).toBe("019");
      const decodedContinentCodeFromName = yield* decodeContinentCodeFromName("Europe");
      expect(decodedContinentCodeFromName).toBe("150");
      const encodedContinentCodeFromName = yield* encodeContinentCodeFromName("150");
      expect(encodedContinentCodeFromName).toBe("Europe");
    })
  );
});
