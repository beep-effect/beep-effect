import {
  application,
  audio,
  image,
  lookup,
  misc,
  OfficialMimeTypeDataByTopLevel,
  OfficialMimeTypeDataTypeValues,
  text,
  video,
} from "@beep/data/MimeTypes";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import * as Struct from "effect/Struct";

describe("MIME type records", () => {
  const mimeTypes = { ...application, ...audio, ...image, ...text, ...video, ...misc };

  it("contains known MIME types", () => {
    expect(mimeTypes["application/json"]).toBeDefined();
    expect(mimeTypes["text/html"]).toBeDefined();
    expect(mimeTypes["image/png"]).toBeDefined();
  });

  it("each entry has source and extensions", () => {
    const json = mimeTypes["application/json"];
    expect(json.source).toBe("iana");
    expect(json.extensions).toContain("json");

    for (const type of Struct.keys(mimeTypes)) {
      const mime = mimeTypes[type];
      expect(["iana", "apache", "nginx"]).toContain(mime.source);
      expect(A.length(mime.extensions)).toBeGreaterThan(0);
    }
  });
});

describe("official IANA media types", () => {
  it("exports generated registry values", () => {
    expect(OfficialMimeTypeDataByTopLevel.application["application/json"].name).toBe("json");
    expect(OfficialMimeTypeDataByTopLevel.text["text/html"].name).toBe("html");
    expect(OfficialMimeTypeDataTypeValues).toContain("application/json");
    expect(OfficialMimeTypeDataTypeValues).toContain("text/html");
  });
});

describe("lookup", () => {
  it("returns MIME type for a bare extension", () => {
    expect(lookup("json")).toBe("application/json");
    expect(lookup("html")).toBe("text/html");
    expect(lookup("png")).toBe("image/png");
    expect(lookup("css")).toBe("text/css");
  });

  it("returns MIME type for an extension with leading dot", () => {
    expect(lookup(".json")).toBe("application/json");
    expect(lookup(".html")).toBe("text/html");
    expect(lookup(".png")).toBe("image/png");
  });

  it("returns MIME type for a full file path", () => {
    expect(lookup("file.json")).toBe("application/json");
    expect(lookup("path/to/file.html")).toBe("text/html");
    expect(lookup("image.png")).toBe("image/png");
  });

  it("is case-insensitive", () => {
    expect(lookup("JSON")).toBe("application/json");
    expect(lookup("HTML")).toBe("text/html");
    expect(lookup(".PNG")).toBe("image/png");
    expect(lookup("file.CSS")).toBe("text/css");
  });

  it("returns false for empty string", () => {
    expect(lookup("")).toBe(false);
  });

  it("returns false for unknown extensions", () => {
    expect(lookup("asdfasdf")).toBe(false);
    expect(lookup(".zzzzz")).toBe(false);
    expect(lookup("file.nonexistent")).toBe(false);
  });

  it("handles common web extensions", () => {
    expect(lookup("js")).toBe("application/javascript");
    expect(lookup("mjs")).toBe("application/javascript");
    expect(lookup("wasm")).toBe("application/wasm");
    expect(lookup("svg")).toBe("image/svg+xml");
    expect(lookup("webp")).toBe("image/webp");
    expect(lookup("woff2")).toBe("font/woff2");
    expect(lookup("webmanifest")).toBe("application/manifest+json");
    expect(lookup("xml")).toBe("application/xml");
    expect(lookup("jpg")).toBe("image/jpeg");
    expect(lookup("gif")).toBe("image/gif");
  });

  it("prefers iana source over apache for shared extensions", () => {
    expect(application["application/vnd.ms-pki.stl"].source).toBe("apache");
    expect(application["application/vnd.ms-pki.stl"].extensions).toContain("stl");
    expect(misc["model/stl"].source).toBe("iana");
    expect(misc["model/stl"].extensions).toContain("stl");
    expect(lookup("stl")).toBe("model/stl");
  });

  it("handles media extensions", () => {
    expect(lookup("mp4")).toBe("video/mp4");
    expect(lookup("mp3")).toBe("audio/mpeg");
    expect(lookup("ogg")).toBe("audio/ogg");
    expect(lookup("webm")).toBe("video/webm");
    expect(lookup("wav")).toBe("audio/x-wav");
    expect(lookup("flac")).toBe("audio/x-flac");
  });

  it("handles document extensions", () => {
    expect(lookup("pdf")).toBe("application/pdf");
    expect(lookup("doc")).toBe("application/msword");
    expect(lookup("docx")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(lookup("xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  });

  it("handles archive extensions", () => {
    expect(lookup("zip")).toBe("application/zip");
    expect(lookup("gz")).toBe("application/gzip");
    expect(lookup("tar")).toBe("application/x-tar");
    expect(lookup("7z")).toBe("application/x-7z-compressed");
  });

  it("handles additional binary and design extensions from the repo allowlist", () => {
    expect(lookup("z")).toBe("application/x-compress");
    expect(lookup("tgz")).toBe("application/x-compressed-tar");
    expect(lookup("a")).toBe("application/x-archive");
    expect(lookup("o")).toBe("application/x-object");
    expect(lookup("lib")).toBe("application/vnd.microsoft.portable-executable");
    expect(lookup("pyc")).toBe("application/x-python-bytecode");
    expect(lookup("pyo")).toBe("application/x-python-bytecode");
    expect(lookup("sqlite")).toBe("application/vnd.sqlite3");
    expect(lookup("sqlite3")).toBe("application/vnd.sqlite3");
    expect(lookup("blend")).toBe("application/x-blender");
    expect(lookup("fla")).toBe("application/vnd.dtg.local.flash");
    expect(lookup("dylib")).toBe("application/octet-stream");
    expect(lookup("app")).toBe("application/octet-stream");
    expect(lookup("node")).toBe("application/octet-stream");
    expect(lookup("rlib")).toBe("application/octet-stream");
    expect(lookup("db")).toBe("application/octet-stream");
    expect(lookup("idx")).toBe("application/octet-stream");
    expect(lookup("sketch")).toBe("application/octet-stream");
    expect(lookup("xd")).toBe("application/octet-stream");
    expect(lookup("max")).toBe("application/octet-stream");
    expect(lookup("lockb")).toBe("application/octet-stream");
    expect(lookup("dat")).toBe("application/octet-stream");
    expect(lookup("data")).toBe("application/octet-stream");
  });
});
