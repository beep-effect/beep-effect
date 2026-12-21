/**
 * Local SCIP JSON adapter with span-scoped re-verification.
 * @packageDocumentation
 * @since 0.0.0
 */
import { PosixPath } from "@beep/schema";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { SymbolResolutionError } from "./AgentMemoryStore.errors.ts";
import { sha256Hex } from "./NodeIdentity.digest.ts";
import { ScipDefinition, ScipRange, SymbolResolution } from "./Scip.models.ts";
import { GlobalScipSymbol, ScipIndex } from "./ScipIndex.models.ts";
import { SymbolResolver } from "./SymbolResolver.service.ts";
import type { SymbolReference } from "./Scip.models.ts";

/**
 * Hashes only a symbol span using whitespace-v1 normalization.
 * **Details**
 * This is a re-verification hint, never a staleness judgment. It is not an
 * AST-equivalence assertion and never hashes a whole file implicitly.
 * **Example** (Hash a defining span)
 * ```ts
 * import { normalizedSymbolSpanHash } from "@beep/agent-memory-store"
 * console.log(normalizedSymbolSpanHash("const publicGoal = 1"))
 * ```
 * @param text - The definition span, without unrelated file bytes.
 * @returns The whitespace-v1 SHA-256 digest effect.
 * @category utilities
 * @since 0.0.0
 */
export const normalizedSymbolSpanHash = (text: string) =>
  sha256Hex(new TextEncoder().encode(Str.replace(/\s+/g, " ")(Str.trim(text))));

const isGlobalSymbol = S.is(GlobalScipSymbol);
const decodeIndex = S.decodeUnknownEffect(S.fromJsonString(ScipIndex));

const selectDefinitionSpan = Effect.fnUntraced(function* (source: string, range: ScipRange) {
  const lines = Str.split(/\r?\n/)(source);
  const startLine = A.get(lines, range.startLine);
  const endLine = A.get(lines, range.endLine);
  if (
    O.isNone(startLine) ||
    O.isNone(endLine) ||
    range.endLine < range.startLine ||
    (range.startLine === range.endLine && range.endCharacter < range.startCharacter) ||
    range.startCharacter > startLine.value.length ||
    range.endCharacter > endLine.value.length
  )
    return yield* SymbolResolutionError.fromUnknown("invalidRange");
  const selected = A.take(A.drop(lines, range.startLine), range.endLine - range.startLine + 1);
  return A.join(
    A.map(selected, (line, i) =>
      Str.slice(i === 0 ? range.startCharacter : 0, i === selected.length - 1 ? range.endCharacter : line.length)(line)
    ),
    "\n"
  );
});

const make = Effect.fnUntraced(function* (root: PosixPath, indexPath: PosixPath) {
  const fs = yield* FileSystem.FileSystem;
  const digest = yield* Digest.Digest;
  const path = yield* Path.Path;
  const index = yield* fs.readFileString(indexPath).pipe(
    Effect.flatMap(decodeIndex),
    Effect.mapError((cause) => SymbolResolutionError.fromUnknown("loadIndex", cause))
  );
  return SymbolResolver.of({
    resolve: Effect.fn("SymbolResolver.resolve")(
      function* (reference: SymbolReference) {
        if (!isGlobalSymbol(reference.symbol))
          return SymbolResolution.cases.unresolved.make({ symbol: reference.symbol });
        const definitions = A.flatMap(index.documents, (document) =>
          A.map(
            A.filter(
              document.occurrences,
              (occurrence) => occurrence.symbol === reference.symbol && (occurrence.symbolRoles & 1) !== 0
            ),
            (occurrence) => ({ document, occurrence })
          )
        );
        const match = A.head(definitions).pipe(O.filter(() => definitions.length === 1));
        if (O.isNone(match)) return SymbolResolution.cases.unresolved.make({ symbol: reference.symbol });
        const wire = match.value.occurrence.range;
        const range =
          wire.length === 3
            ? ScipRange.make({ startLine: wire[0], startCharacter: wire[1], endLine: wire[0], endCharacter: wire[2] })
            : ScipRange.make({ startLine: wire[0], startCharacter: wire[1], endLine: wire[2], endCharacter: wire[3] });
        const source = yield* fs.readFileString(path.join(root, match.value.document.relativePath));
        const span = yield* selectDefinitionSpan(source, range);
        const actualSpanHash = yield* normalizedSymbolSpanHash(span).pipe(Effect.provideService(Digest.Digest, digest));
        const definition = ScipDefinition.make({
          relativePath: PosixPath.make(match.value.document.relativePath),
          range,
        });
        return actualSpanHash === reference.spanHash
          ? SymbolResolution.cases.live.make({ symbol: reference.symbol, definition })
          : SymbolResolution.cases.reverify.make({
              symbol: reference.symbol,
              definition,
              expectedSpanHash: reference.spanHash,
              actualSpanHash,
            });
      },
      Effect.mapError((cause) => SymbolResolutionError.fromUnknown("resolve", cause))
    ),
  });
});

/**
 * Loads an existing SCIP JSON index and owns its definition lookup.
 * **Example** (Provide a local index)
 * ```ts
 * import { makeScipSymbolResolverLayer } from "@beep/agent-memory-store"
 * import { PosixPath } from "@beep/schema/PosixPath"
 * console.log(makeScipSymbolResolverLayer(PosixPath.make("source"), PosixPath.make("index.scip.json")))
 * ```
 * @param root - Local source root containing the indexed documents.
 * @param indexPath - Local SCIP JSON index to decode and own.
 * @returns A layer providing exact-symbol resolution over local filesystem services.
 * @category layers
 * @since 0.0.0
 */
export const makeScipSymbolResolverLayer: {
  (
    root: PosixPath,
    indexPath: PosixPath
  ): Layer.Layer<SymbolResolver, SymbolResolutionError, FileSystem.FileSystem | Path.Path>;
  (
    indexPath: PosixPath
  ): (root: PosixPath) => Layer.Layer<SymbolResolver, SymbolResolutionError, FileSystem.FileSystem | Path.Path>;
} = dual(2, (root: PosixPath, indexPath: PosixPath) =>
  Layer.effect(SymbolResolver, make(root, indexPath)).pipe(Layer.provide(Digest.layerWebCrypto))
);
