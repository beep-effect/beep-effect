import {
  FrontmatterDecodeError,
  FrontmatterEncodeError,
  FrontmatterFormatMismatchError,
} from "@beep/markdown/Frontmatter";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

it.effect("frontmatter failures expose precise messages and retain structured causes", () =>
  Effect.sync(() => {
    const cause = { detail: "bad value" };
    const decode = FrontmatterDecodeError.make({ format: "json", cause });
    const encode = FrontmatterEncodeError.make({ format: "toml", cause });
    assert.strictEqual(decode.message, "frontmatter json content failed to parse");
    assert.strictEqual(encode.message, "frontmatter toml content failed to serialize");
    assert.strictEqual(decode.cause, cause);
    assert.strictEqual(encode.cause, cause);
    assert.strictEqual(
      FrontmatterFormatMismatchError.make({ expected: "json", actual: "yaml" }).message,
      "frontmatter format mismatch: the json codec cannot decode a yaml capture"
    );
  })
);
