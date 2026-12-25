import { MimeTypesData } from "@beep/data";
import { extractMimeExtensions, MimeType } from "@beep/schema";
import { it } from "@beep/test-runner";
import { Struct } from "@beep/utils";
import { describe, expect } from "@effect/vitest";

describe("MimeType helpers", () => {
  it("dedupes extracted file extensions while preserving first-seen order", () => {
    const sample = {
      "application/example-a": {
        source: "repo",
        extensions: ["one", "two"] as const,
      },
      "application/example-b": {
        source: "repo",
        extensions: ["two", "three"] as const,
      },
    } as const;

    expect(extractMimeExtensions(sample)).toEqual(["one", "two", "three"]);
  });
});

describe("MimeType kinds", () => {
  it("preserves schema instance methods on the exported kit", () => {
    expect(MimeType).toHaveProperty("annotate");
  });

  it("keeps representative category members on the exported schema kits", () => {
    expect(MimeType.kinds.Application.literals).toContain("application/json");
    expect(MimeType.kinds.Text.literals).toContain("text/html");
    expect(MimeType.kinds.Image.literals).toContain("image/png");
    expect(MimeType.kinds.Audio.literals).toContain("audio/mpeg");
  });

  it("keeps the category kits aligned with the generated IANA media type data", () => {
    expect(MimeType.literals).toEqual(MimeTypesData.OfficialMimeTypeDataTypeValues);
    expect(MimeType.kinds.Application.literals).toEqual(
      Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.application)
    );
    expect(MimeType.kinds.Video.literals).toEqual(Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.video));
    expect(MimeType.kinds.Text.literals).toEqual(Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.text));
    expect(MimeType.kinds.Image.literals).toEqual(Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.image));
    expect(MimeType.kinds.Audio.literals).toEqual(Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.audio));
    expect(MimeType.kinds.Misc.literals).toEqual(Struct.keys(MimeTypesData.OfficialMimeTypeDataByTopLevel.misc));
  });
});
