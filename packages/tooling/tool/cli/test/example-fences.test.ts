import { exampleFences } from "@beep/repo-cli/test/Docgen";
import { A, Str } from "@beep/utils";
import { describe, expect, it } from "@effect/vitest";
import { assertFailure, assertSuccess } from "@effect/vitest/utils";
import { pipe } from "effect/Function";
import * as Result from "effect/Result";

const NEVER_CLOSED = "Code block does not have a matching closing fence";

const codeOf = (markdown: string) =>
  Result.map(
    exampleFences(markdown),
    A.map((fence) => fence.code)
  );

const fencesOf = (markdown: string) => Result.getOrThrow(exampleFences(markdown));

describe("exampleFences", () => {
  it.each([
    ["backticks", "a\n\n```ts\nconst a = 1\n```\n\nb"],
    ["tildes", "a\n\n~~~ts\nconst a = 1\n~~~~\n\nb"],
    ["metadata after backticks", "a\n\n```ts a=1\nconst a = 1\n```\n\nb"],
    ["metadata after tildes", "a\n\n~~~ts a=1\nconst a = 1\n~~~~\n\nb"],
    ["a marker run inside prose before it", "Write ```ts to open one.\n\n```ts\nconst a = 1\n```"],
  ])("reads a TypeScript fence with %s", (_, markdown) => {
    assertSuccess(codeOf(markdown), ["const a = 1"]);
  });

  it.each([
    "a\n\n```ts skip-type-checking a=1\nconst a = 1\n```\n\nb",
    "a\n\n~~~ts skip-type-checking a=1\nconst a = 1\n~~~~\n\nb",
    "a\n\n```tsx skip-type-checking\nconst view = <div />\n```\n\nb",
    "a\n\n```json\n{}\n```\n\nb",
    "a `` b ~~ c",
    "    ```ts\n    x\n    ```",
  ])("leaves out a text without a fence to type-check: %j", (markdown) => {
    assertSuccess(codeOf(markdown), []);
  });

  it("reads an empty TypeScript fence", () => {
    assertSuccess(codeOf("~~~ts\n~~~"), [""]);
  });

  it("keeps the extension of a tsx fence", () => {
    expect(
      A.map(fencesOf("~~~tsx custom=value\nconst view = <div />\n~~~"), (fence) => [
        fence.code,
        fence.extension,
        fence.infoString,
      ])
    ).toEqual([["const view = <div />", ".tsx", "tsx custom=value"]]);
  });

  it("gives the raw info string and the exact source offsets", () => {
    const source = "before\n```typescript import.meta.vitest name='sample'\nconst value = 1\n```\nafter";
    const [fence] = fencesOf(source);

    expect(fence).toBeDefined();
    if (fence === undefined) return;
    expect(fence.infoString).toBe("typescript import.meta.vitest name='sample'");
    expect(pipe(source, Str.slice(fence.infoStart, fence.infoEnd))).toBe(fence.infoString);
    expect(pipe(source, Str.slice(fence.codeStart, fence.codeEnd))).toBe("const value = 1\n");
    expect(pipe(source, Str.slice(fence.fenceStart, fence.fenceEnd))).toBe(
      "```typescript import.meta.vitest name='sample'\nconst value = 1\n```"
    );
    expect(fence.extension).toBe(".ts");
  });

  it("marks only verbatim fence bodies as spliceable in place", () => {
    const source =
      "```ts\r\nconst a = 1\r\n```\n\n> ```ts\n> const b = 2\n> ```\n\n- item\n\n  ```ts\n  const c = 3\n  ```\n";

    assertSuccess(codeOf(source), ["const a = 1", "const b = 2", "const c = 3"]);
    expect(A.map(fencesOf(source), (fence) => fence.inPlace)).toEqual([true, false, false]);
  });

  it.each(["a\n\n```ts\nconst a = 1", "a\n\n~~~ts\nconst a = 1", "```ts\nconst a = 1\n~~~\nconst b = 2"])(
    "fails on a fence that is never closed: %j",
    (markdown) => {
      assertFailure(codeOf(markdown), NEVER_CLOSED);
    }
  );

  it("keeps a marker run inside a body line in the body", () => {
    assertSuccess(codeOf('```ts\nconst f = extract("~~~ts\\n1\\n~~~")\n```'), ['const f = extract("~~~ts\\n1\\n~~~")']);
  });

  it("reads a four-backtick fence and ends the span at the closing line", () => {
    const source = "````ts\nconst a = 1\n  ````\n";
    const [fence] = fencesOf(source);

    expect(fence).toBeDefined();
    if (fence === undefined) return;
    expect([fence.infoString, fence.code]).toEqual(["ts", "const a = 1"]);
    expect(pipe(source, Str.slice(fence.codeStart, fence.codeEnd))).toBe("const a = 1\n");
    expect(pipe(source, Str.slice(fence.fenceStart, fence.fenceEnd))).toBe("````ts\nconst a = 1\n  ````");
  });
});
