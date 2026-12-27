import { extractMimeExtensions, MimeType } from "@beep/schema";
import { it } from "@beep/test-runner";
import { A, Str, Struct } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import mimeDb from "mime-db";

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

  it("skips a media type without extensions", () => {
    expect(extractMimeExtensions({ "application/bare": {}, "application/example": { extensions: ["one"] } })).toEqual([
      "one",
    ]);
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

  it("splits the media types of mime-db into its categories", () => {
    const { Application, Audio, Image, Misc, Text, Video } = MimeType.kinds;
    const named = { "application/": Application, "audio/": Audio, "image/": Image, "text/": Text, "video/": Video };
    const all: ReadonlyArray<string> = Struct.keys(mimeDb);
    expect(MimeType.literals).toEqual(all);
    for (const [prefix, kind] of Struct.entries(named)) {
      expect(kind.literals).toEqual(A.filter(all, Str.startsWith(prefix)));
    }
    expect(Misc.literals).toEqual(
      A.filter(all, (type) => !A.some(Struct.keys(named), (prefix) => Str.startsWith(prefix)(type)))
    );
  });
});
