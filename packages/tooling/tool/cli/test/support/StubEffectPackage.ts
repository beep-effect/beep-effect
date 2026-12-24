import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

export const STUB_EFFECT_MANIFEST = A.join(
  [
    "{",
    '  "name": "effect",',
    '  "version": "0.0.0-stub",',
    '  "exports": { "./*": { "types": "./dist/*.d.ts" } }',
    "}",
    "",
  ],
  "\n"
);

const STUB_DECLARATIONS: ReadonlyArray<readonly [string, string]> = [
  [
    "Schema",
    A.join(
      [
        'import type { Check } from "./SchemaAST.js";',
        "export interface Codec<T, E = T, RD = never, RE = never> {",
        "  readonly Type: T;",
        "  readonly Encoded: E;",
        "  readonly DecodingServices: RD;",
        "  readonly EncodingServices: RE;",
        "}",
        "export declare const String: Codec<string>;",
        "export declare const NumberFromString: Codec<number, string>;",
        "export declare const DurationFromMillis: Codec<{ readonly millis: number }, number>;",
        "export declare function isMinLength(n: number): Check<string>;",
        "export declare function Struct<F>(fields: F): Codec<F>;",
        "export declare const annotations: { readonly a: 1 };",
        "export declare class Klass {}",
        "export type OnlyAType = string;",
        "",
      ],
      "\n"
    ),
  ],
  ["SchemaAST", "export interface Check<in I> {\n  readonly run: (input: I) => boolean;\n}\n"],
  ["SchemaGetter", "export declare const trim: () => string;\nexport declare const Model: number;\n"],
  ["SchemaTransformation", "export declare const durationFromMillis: number;\n"],
];

const STUB_SOURCES: ReadonlyArray<readonly [string, string]> = [
  [
    "Schema",
    A.join(
      [
        'import * as Other from "./Other.ts";',
        "/** Hidden constant. */",
        "const hidden = 1;",
        "/**",
        " * Decodes a {@link String} value. Further detail.",
        " *",
        " * @category schemas",
        " */",
        "export const String = hidden;",
        "/**",
        " * **Example** (Read it)",
        " *",
        " * Parses a number from a string",
        " *",
        " * @category",
        " */",
        "export const NumberFromString = Other;",
        "/** First overload. @category checks */",
        "export function isMinLength(): void;",
        "/** Second overload. */",
        "export function isMinLength(n?: number): void {}",
        "/** @since 1.0.0 */",
        "export class Klass {}",
        "/** Anonymous default. */",
        "export default function () {}",
        "",
      ],
      "\n"
    ),
  ],
  ["SchemaGetter", "/**\n * Trims a string.\n *\n * @category transforming\n */\nexport const trim = 1;\n"],
  ["SchemaTransformation", "export const durationFromMillis = 1;\n"],
];

export const writeStubEffect = Effect.fn(function* (root: string, withSources: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const effectRoot = path.join(root, "node_modules", "effect");
  yield* fs.makeDirectory(path.join(effectRoot, "dist"), { recursive: true });
  yield* fs.makeDirectory(path.join(effectRoot, "src"), { recursive: true });
  yield* fs.writeFileString(path.join(effectRoot, "package.json"), STUB_EFFECT_MANIFEST);
  yield* Effect.forEach(
    STUB_DECLARATIONS,
    ([module, text]) => fs.writeFileString(path.join(effectRoot, "dist", `${module}.d.ts`), text),
    { concurrency: 1, discard: true }
  );
  yield* Effect.forEach(
    withSources ? STUB_SOURCES : [],
    ([module, text]) => fs.writeFileString(path.join(effectRoot, "src", `${module}.ts`), text),
    { concurrency: 1, discard: true }
  );
});
