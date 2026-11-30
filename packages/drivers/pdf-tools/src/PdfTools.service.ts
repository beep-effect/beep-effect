/**
 * PDF tools service: `rsvg-convert` SVG → PDF, pdf-lib structure inspection,
 * poppler `pdftoppm` page rasters measured without leaving the driver, and
 * the markup-reading verbs a review round needs (text blocks with their
 * rectangles, raster ink coverage between two pages, annotation objects).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Run } from "@beep/commands/Run";
import { $PdfToolsId } from "@beep/identity/packages";
import { A, O, Str } from "@beep/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { PDFDocument } from "pdf-lib";
import { inkCoverageOf } from "./internal/coverage.ts";
import { measureP6 } from "./internal/ppm.ts";
import { annotationsOf, structureOf } from "./internal/structure.ts";
import { parseBboxLayout } from "./internal/words.ts";
import { PdfToolsError } from "./PdfTools.errors.ts";
import {
  InkCoverageRequest,
  PageTextRequest,
  PinnedFontconfigRequest,
  PngRequest,
  RasterRequest,
  SvgToPdfRequest,
  SvgToPdfResult,
} from "./PdfTools.models.ts";
import type { CommandFailedError, CommandOutputError } from "@beep/commands/Run";
import type {
  InkCoverage,
  PdfAnnotation,
  PdfStructure,
  PdfVersion,
  RasterMetrics,
  TextBlock,
} from "./PdfTools.models.ts";

const $I = $PdfToolsId.create("PdfTools.service");
const validateSvgToPdfRequest = S.decodeUnknownEffect(S.toType(SvgToPdfRequest));
const validateRasterRequest = S.decodeUnknownEffect(S.toType(RasterRequest));
const validatePngRequest = S.decodeUnknownEffect(S.toType(PngRequest));
const validatePageTextRequest = S.decodeUnknownEffect(S.toType(PageTextRequest));
const validateInkCoverageRequest = S.decodeUnknownEffect(S.toType(InkCoverageRequest));
const COVERAGE_INK_MAX_LUMA = 128;
const encoder = new TextEncoder();

// decision: multi-svg-stamps-pdf-header
const pdfHeader = /^%PDF-1\.\d/;

const rsvgFormatOf = (request: SvgToPdfRequest): string =>
  A.length(request.svgPaths) === 1 ? `pdf${request.pdfVersion}` : "pdf";

const stampHeader = (bytes: Uint8Array, version: PdfVersion): O.Option<Uint8Array> => {
  if (!pdfHeader.test(new TextDecoder("latin1").decode(bytes.subarray(0, 8)))) {
    return O.none();
  }
  const stamped = bytes.slice();
  stamped.set(encoder.encode(`%PDF-${version}`), 0);
  return O.some(stamped);
};

/**
 * The fontconfig file a pinned conversion runs under.
 *
 * **Details**
 *
 * The file names `fonts.directory` as the only font directory (fontconfig
 * reads it recursively) and includes no system configuration, so no host font
 * is visible. Each alias rebinds its requested family to the resolved family
 * with a strong binding. `cacheDirectory` holds fontconfig's scan cache.
 *
 * **Example** (Pin one family)
 *
 * ```ts
 * import { FontFamilyAlias, PinnedFontconfigRequest, PinnedFonts, pinnedFontconfig } from "@beep/pdf-tools"
 * import * as Effect from "effect/Effect"
 *
 * const fonts = PinnedFonts.make({
 *   directory: "/fonts",
 *   families: [FontFamilyAlias.make({ requested: "Arial", family: "Arial" })]
 * })
 * const document = pinnedFontconfig(PinnedFontconfigRequest.make({ fonts, cacheDirectory: "/tmp/fc-cache" }))
 * console.log(Effect.isEffect(document)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const pinnedFontconfig = ({
  fonts,
  cacheDirectory,
}: PinnedFontconfigRequest): Effect.Effect<string, PdfToolsError> => {
  const element = (name: string, attributes: Readonly<Record<string, string>>, children: Array<Xml.Element | string>) =>
    ({ name, attributes, children }) satisfies Xml.Element;
  const family = (name: string) => element("string", {}, [name]);
  const root = element("fontconfig", {}, [
    "\n  ",
    element("dir", {}, [fonts.directory]),
    "\n  ",
    element("cachedir", {}, [cacheDirectory]),
    ...A.flatMap(fonts.families, (alias) => [
      "\n  ",
      element("match", { target: "pattern" }, [
        element("test", { name: "family", qual: "any" }, [family(alias.requested)]),
        element("edit", { name: "family", mode: "assign", binding: "strong" }, [family(alias.family)]),
      ]),
    ]),
    "\n",
  ]);
  const events: ReadonlyArray<Xml.Event> = [
    { _tag: "Declaration", version: "1.0" },
    { _tag: "Text", text: "\n" },
    { _tag: "Doctype", name: "fontconfig", systemId: "urn:fontconfig:fonts.dtd" },
    { _tag: "Text", text: "\n" },
    ...Xml.toEvents(root),
    { _tag: "Text", text: "\n" },
  ];
  return Stream.fromIterable(events).pipe(
    Stream.pipeThroughChannel(Xml.encodeString()),
    Stream.mkString,
    Effect.mapError((cause) =>
      PdfToolsError.fromUnknown("invalid-request", "The pinned fonts do not form a fontconfig document.", cause)
    )
  );
};

/**
 * Technical knobs: executable names, the process kill grace period, and how
 * much `inspect` may inflate while checking a file's streams.
 *
 * **Example** (Defaults)
 *
 * ```ts
 * import { PdfToolsConfig } from "@beep/pdf-tools"
 *
 * console.log(PdfToolsConfig.make({}).rsvgConvertPath)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class PdfToolsConfig extends S.Opaque<PdfToolsConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    rsvgConvertPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("rsvg-convert")),
      S.annotateKey({ description: "rsvg-convert executable. Defaults to the PATH name." })
    ),
    pdftoppmPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("pdftoppm")),
      S.annotateKey({ description: "pdftoppm executable. Defaults to the PATH name." })
    ),
    pdftotextPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("pdftotext")),
      S.annotateKey({ description: "pdftotext executable. Defaults to the PATH name." })
    ),
    forceKillAfterMillis: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(120_000)),
      S.annotateKey({
        description:
          "Grace between SIGTERM and SIGKILL when a run is interrupted, including by the timeout. Defaults to two minutes.",
      })
    ),
    timeoutMillis: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(120_000)),
      S.annotateKey({
        description: "Longest a single tool run may take before it is stopped. Defaults to two minutes.",
      })
    ),
    maxInflatedBytes: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(512 * 1024 * 1024)),
      S.annotateKey({
        description:
          "Bytes `inspect` may inflate while checking one file's FlateDecode streams; past it the check stops and reports `limit-reached`. Defaults to 512 MiB.",
      })
    ),
  }).pipe(
    $I.annoteSchema("PdfToolsConfig", {
      description:
        "Executable paths, per-run timeout, kill grace period, and stream-check inflate limit for the PDF tools driver.",
    })
  )
) {}

/**
 * Runtime shape exposed by the {@link PdfTools} service.
 *
 * **Details**
 *
 * `pageText` returns the raw, non-layout text of one page: layout mode pads
 * lines with leading spaces, which defeats a whole-line match. `pageWords`
 * reads `pdftotext -bbox-layout`, which keeps side-by-side callouts apart
 * where `-layout` merges them into one line. `inkCoverage` renders both
 * pages without anti-aliasing, so an edge is ink or paper, never a gray that
 * one export draws darker than the other.
 *
 * **Gotchas**
 *
 * Each tool stream is captured up to 256 MiB, above the process kit's 16 MiB
 * default, because the `-bbox-layout` XHTML outgrows 16 MiB on long PDFs; a
 * larger stream fails with `tool-failed`. A tool that times out is stopped
 * and fails with `tool-failed`.
 *
 * `inspect` looks at no more than 128 `/ObjStm`, `/XRef` and `/XRefStm`
 * names, names inside stream data included, when it searches the file for
 * object and cross-reference streams; past that it reports
 * `containerDiscovery: "limit-reached"` and still returns the structure.
 *
 * **Example** (Stub PdfToolsShape service)
 *
 * ```ts
 * import type { PdfToolsShape } from "@beep/pdf-tools"
 * import * as Effect from "effect/Effect";
 * const service: PdfToolsShape = {
 *   svgToPdf: () => Effect.die("not implemented"),
 *   inspect: () => Effect.die("not implemented"),
 *   measurePage: () => Effect.die("not implemented"),
 *   renderPng: () => Effect.die("not implemented"),
 *   pageText: () => Effect.die("not implemented"),
 *   pageWords: () => Effect.die("not implemented"),
 *   inkCoverage: () => Effect.die("not implemented"),
 *   annotations: () => Effect.die("not implemented")
 * }
 * console.log(service)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface PdfToolsShape {
  readonly annotations: (pdfPath: string) => Effect.Effect<ReadonlyArray<PdfAnnotation>, PdfToolsError>;
  readonly inkCoverage: (request: InkCoverageRequest) => Effect.Effect<InkCoverage, PdfToolsError>;
  readonly inspect: (pdfPath: string) => Effect.Effect<PdfStructure, PdfToolsError>;
  readonly measurePage: (request: RasterRequest) => Effect.Effect<RasterMetrics, PdfToolsError>;
  readonly pageText: (request: PageTextRequest) => Effect.Effect<string, PdfToolsError>;
  readonly pageWords: (request: PageTextRequest) => Effect.Effect<ReadonlyArray<TextBlock>, PdfToolsError>;
  readonly renderPng: (request: PngRequest) => Effect.Effect<string, PdfToolsError>;
  readonly svgToPdf: (request: SvgToPdfRequest) => Effect.Effect<SvgToPdfResult, PdfToolsError>;
}

const toolFailure = (
  error: CommandFailedError | CommandOutputError,
  executable: string,
  what: string,
  timeoutMillis: number
): PdfToolsError =>
  Match.value(error).pipe(
    Match.tag("CommandOutputError", (tooLarge) =>
      PdfToolsError.fromUnknown(
        "tool-failed",
        `${executable} produced more output than the capture limit while ${what}.`,
        tooLarge
      )
    ),
    Match.when({ kind: "timeout" }, () =>
      PdfToolsError.make({
        reason: "tool-failed",
        message: `${executable} timed out after ${timeoutMillis} ms while ${what}.`,
      })
    ),
    Match.orElse((failed) =>
      PdfToolsError.fromUnknown("tool-unavailable", `Failed to run ${executable}; is it installed?`, failed.cause)
    )
  );

const perStreamCaptureCeilingBytes = 256 * 1024 * 1024;

const makeService = Effect.fn("PdfTools.makeService")(function* (config: PdfToolsConfig) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const run = (
    executable: string,
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>>,
    what: string
  ): Effect.Effect<string, PdfToolsError> => {
    const command = Run.extendEnv(
      ChildProcess.make(executable, args, {
        forceKillAfter: `${config.forceKillAfterMillis} millis`,
        stdin: "ignore",
        stderr: "pipe",
        stdout: "pipe",
      }),
      { ...env }
    );
    return Run.collect(command, {
      timeout: `${config.timeoutMillis} millis`,
      maxOutputBytes: perStreamCaptureCeilingBytes,
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.mapError((error) => toolFailure(error, executable, what, config.timeoutMillis)),
      Effect.flatMap((output) =>
        output.exitCode === 0
          ? Effect.succeed(output.stdout)
          : Effect.fail(
              PdfToolsError.make({
                reason: "tool-failed",
                message: `${executable} exited ${output.exitCode} while ${what}.`,
                cause: O.some(Str.trim(output.stderr)),
              })
            )
      )
    );
  };

  const svgToPdf = Effect.fn("PdfTools.svgToPdf")(function* (rawRequest: SvgToPdfRequest) {
    const request = yield* validateSvgToPdfRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid SVG to PDF request.", cause))
    );
    const outputPath = path.resolve(request.outputPath);
    const io = (what: string) => (cause: unknown) => PdfToolsError.fromUnknown("io", what, cause);
    const dir = yield* fs
      .makeTempDirectoryScoped({ prefix: "beep-pdf-tools-" })
      .pipe(Effect.mapError(io("Could not create a temp directory.")));
    const fontconfig = yield* O.match(request.fonts, {
      onNone: () => Effect.succeed({}),
      onSome: Effect.fnUntraced(function* (fonts) {
        if (!(yield* fs.exists(fonts.directory).pipe(Effect.orElseSucceed(() => false)))) {
          return yield* PdfToolsError.make({
            reason: "invalid-request",
            message: `The pinned font directory "${fonts.directory}" does not exist.`,
          });
        }
        const file = path.join(dir, "fonts.conf");
        const document = yield* pinnedFontconfig(
          PinnedFontconfigRequest.make({ fonts, cacheDirectory: path.join(dir, "fontconfig-cache") })
        );
        yield* fs.writeFileString(file, document).pipe(Effect.mapError(io(`Could not write "${file}".`)));
        return { FONTCONFIG_FILE: file };
      }),
    });
    const env = { SOURCE_DATE_EPOCH: `${request.sourceDateEpoch}`, ...fontconfig };
    const pageCount = A.length(request.svgPaths);
    const converted = path.join(dir, "converted.pdf");
    yield* run(
      config.rsvgConvertPath,
      [
        "--format",
        rsvgFormatOf(request),
        "--output",
        converted,
        ...A.map(request.svgPaths, (svgPath) => path.resolve(svgPath)),
      ],
      env,
      `converting ${pageCount} SVG ${pageCount === 1 ? "page" : "pages"} to PDF`
    );
    const written = yield* fs.readFile(converted).pipe(Effect.mapError(io(`Could not read "${converted}".`)));
    const pdf = yield* stampHeader(written, request.pdfVersion).pipe(
      Effect.fromOption(() =>
        PdfToolsError.make({ reason: "parse", message: `${config.rsvgConvertPath} wrote no %PDF-1.x header.` })
      )
    );
    yield* fs.writeFile(outputPath, pdf).pipe(Effect.mapError(io(`Could not write "${outputPath}".`)));
    return SvgToPdfResult.make({ outputPath, pageCount, bytes: pdf.byteLength });
  }, Effect.scoped);

  const loadDocument = Effect.fn("PdfTools.loadDocument")(function* (pdfPath: string) {
    const bytes = yield* fs
      .readFile(pdfPath)
      .pipe(Effect.mapError((cause) => PdfToolsError.fromUnknown("io", `Could not read "${pdfPath}".`, cause)));
    const doc = yield* Effect.tryPromise({
      try: () => PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }),
      catch: (cause) => PdfToolsError.fromUnknown("parse", `pdf-lib could not parse "${pdfPath}".`, cause),
    });
    return { bytes, doc };
  });

  const inspect = Effect.fn("PdfTools.inspect")(function* (pdfPath: string) {
    const loaded = yield* loadDocument(pdfPath);
    return yield* Effect.try({
      try: () => structureOf({ ...loaded, maxInflatedBytes: config.maxInflatedBytes }),
      catch: (cause) => PdfToolsError.fromUnknown("parse", `Could not walk the structure of "${pdfPath}".`, cause),
    });
  });

  const annotations = Effect.fn("PdfTools.annotations")(function* (pdfPath: string) {
    const { doc } = yield* loadDocument(pdfPath);
    return yield* Effect.try({
      try: () => annotationsOf(doc),
      catch: (cause) => PdfToolsError.fromUnknown("parse", `Could not read the annotations of "${pdfPath}".`, cause),
    });
  });

  const tempDir = fs
    .makeTempDirectoryScoped({ prefix: "beep-pdf-tools-" })
    .pipe(Effect.mapError((cause) => PdfToolsError.fromUnknown("io", "Could not create a temp directory.", cause)));

  const rasterise = Effect.fn("PdfTools.rasterise")(function* (options: {
    readonly pdfPath: string;
    readonly page: number;
    readonly dpi: number;
    readonly antiAlias: boolean;
    readonly prefix: string;
  }) {
    const page = `${options.page}`;
    yield* run(
      config.pdftoppmPath,
      [
        "-r",
        `${options.dpi}`,
        "-f",
        page,
        "-l",
        page,
        "-singlefile",
        ...(options.antiAlias ? [] : ["-aa", "no", "-aaVector", "no"]),
        path.resolve(options.pdfPath),
        options.prefix,
      ],
      {},
      `rasterising page ${page} at ${options.dpi} dpi`
    );
    return yield* fs
      .readFile(`${options.prefix}.ppm`)
      .pipe(Effect.mapError((cause) => PdfToolsError.fromUnknown("io", "Could not read the rendered PPM.", cause)));
  });

  const measurePage = Effect.fn("PdfTools.measurePage")(function* (rawRequest: RasterRequest) {
    const request = yield* validateRasterRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid raster request.", cause))
    );
    const dir = yield* tempDir;
    const ppm = yield* rasterise({
      pdfPath: request.pdfPath,
      page: request.page,
      dpi: request.dpi,
      antiAlias: request.antiAlias,
      prefix: path.join(dir, "page"),
    });
    return yield* Effect.try({
      try: () => measureP6({ bytes: ppm, dpi: request.dpi, blackThreshold: request.blackThreshold }),
      catch: (cause) => PdfToolsError.fromUnknown("parse", "Could not decode the rendered PPM.", cause),
    });
  }, Effect.scoped);

  const inkCoverage = Effect.fn("PdfTools.inkCoverage")(function* (rawRequest: InkCoverageRequest) {
    const request = yield* validateInkCoverageRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid ink-coverage request.", cause))
    );
    const dir = yield* tempDir;
    const base = yield* rasterise({
      pdfPath: request.base.pdfPath,
      page: request.base.page,
      dpi: request.dpi,
      antiAlias: false,
      prefix: path.join(dir, "base"),
    });
    const marked = yield* rasterise({
      pdfPath: request.marked.pdfPath,
      page: request.marked.page,
      dpi: request.dpi,
      antiAlias: false,
      prefix: path.join(dir, "marked"),
    });
    return yield* Effect.try({
      try: () => inkCoverageOf({ base, marked, dilatePx: request.dilatePx, blackThreshold: COVERAGE_INK_MAX_LUMA }),
      catch: (cause) => PdfToolsError.fromUnknown("parse", "Could not decode the rendered PPMs.", cause),
    });
  }, Effect.scoped);

  const renderPng = Effect.fn("PdfTools.renderPng")(function* (rawRequest: PngRequest) {
    const request = yield* validatePngRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid PNG request.", cause))
    );
    const outputPath = path.resolve(request.outputPath);
    const prefix = Str.endsWith(".png")(outputPath) ? Str.slice(0, -".png".length)(outputPath) : outputPath;
    const page = `${request.page}`;
    yield* run(
      config.pdftoppmPath,
      ["-png", "-r", `${request.dpi}`, "-f", page, "-l", page, "-singlefile", path.resolve(request.pdfPath), prefix],
      {},
      `rendering page ${page} to PNG`
    );
    return `${prefix}.png`;
  });

  const pageText = Effect.fn("PdfTools.pageText")(function* (rawRequest: PageTextRequest) {
    const request = yield* validatePageTextRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid page-text request.", cause))
    );
    const page = `${request.page}`;
    return yield* run(
      config.pdftotextPath,
      ["-f", page, "-l", page, "-enc", "UTF-8", path.resolve(request.pdfPath), "-"],
      {},
      `extracting the text of page ${page}`
    );
  });

  const pageWords = Effect.fn("PdfTools.pageWords")(function* (rawRequest: PageTextRequest) {
    const request = yield* validatePageTextRequest(rawRequest).pipe(
      Effect.mapError((cause) => PdfToolsError.fromUnknown("invalid-request", "Invalid page-words request.", cause))
    );
    const page = `${request.page}`;
    const xhtml = yield* run(
      config.pdftotextPath,
      ["-bbox-layout", "-f", page, "-l", page, "-enc", "UTF-8", path.resolve(request.pdfPath), "-"],
      {},
      `extracting the text blocks of page ${page}`
    );
    return yield* parseBboxLayout(xhtml);
  });

  return {
    svgToPdf,
    inspect,
    measurePage,
    renderPng,
    pageText,
    pageWords,
    inkCoverage,
    annotations,
  } satisfies PdfToolsShape;
});

/**
 * Effect service for the PDF tools driver.
 *
 * **Example** (Reference the PdfTools service)
 *
 * ```ts
 * import { PdfTools } from "@beep/pdf-tools"
 *
 * console.log(PdfTools)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class PdfTools extends Context.Service<PdfTools, PdfToolsShape>()($I`PdfTools`) {
  /**
   * Build the PDF tools service layer.
   *
   * **Details**
   *
   * The layer never probes the executables; a missing tool surfaces as a
   * `tool-unavailable` {@link PdfToolsError} on first use.
   *
   * **Example** (Create the service layer)
   *
   * ```ts
   * import { PdfTools } from "@beep/pdf-tools"
   *
   * const layer = PdfTools.makeLayer()
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeLayer = (
    config?: PdfToolsConfig | undefined
  ): Layer.Layer<PdfTools, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path> =>
    Layer.effect(PdfTools, Effect.map(makeService(config ?? PdfToolsConfig.make({})), PdfTools.of));
}
