/**
 * Ports the capability needs an adapter for: a geometry engine that builds and
 * projects the model, and a PDF backend that converts, inspects, and renders.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as O from "effect/Option"

import type { EmailConfirmation } from "./Approval.schemas.ts"
import type { Camera, EdgeSet, ModelSpec, ModelSummary, ShadingPlan } from "./Geometry.schemas.ts"
import type { EngineInfo } from "./Manifest.schemas.ts"
import type { SheetFonts } from "./Sheet.schemas.ts"
import type { DrawingError } from "./TechnicalDrawing.errors.ts"
import type { PageMetrics, PdfFacts } from "./Validation.schemas.ts"
import { $TechnicalDrawingId } from "./internal/TechnicalDrawingId.ts"

const $I = $TechnicalDrawingId.create("TechnicalDrawing.ports")

/**
 * Shape of the {@link GeometryEngine} port.
 *
 * **Example** (Report an unavailable geometry engine)
 *
 * ```ts
 * import type { GeometryEngineShape } from "@beep/technical-drawing/TechnicalDrawing.ports"
 * import { DrawingError } from "@beep/technical-drawing/TechnicalDrawing.errors"
 * import * as Effect from "effect/Effect"
 *
 * const info: GeometryEngineShape["info"] = Effect.fail(
 *   DrawingError.make({ reason: "geometry", message: "No geometry engine loaded" })
 * )
 * console.log(Effect.runSync(Effect.flip(info)).reason) // geometry
 * ```
 *
 * @category ports
 */
export interface GeometryEngineShape {
  readonly info: Effect.Effect<EngineInfo, DrawingError>
  readonly project: (
    model: ModelSpec,
    cameras: ReadonlyArray<Camera>,
    shading: O.Option<ShadingPlan>
  ) => Effect.Effect<ReadonlyArray<EdgeSet>, DrawingError>
  readonly summarize: (model: ModelSpec) => Effect.Effect<ModelSummary, DrawingError>
}

/**
 * Geometry engine port: builds the model and projects it with hidden-line
 * removal under each camera, optionally with straight-line surface shading
 * hidden by the same pass.
 *
 * **Example** (Reference the port)
 *
 * ```ts
 * import { GeometryEngine } from "@beep/technical-drawing/TechnicalDrawing.ports"
 *
 * console.log(GeometryEngine)
 * ```
 *
 * @category ports
 */
export class GeometryEngine extends Context.Service<GeometryEngine, GeometryEngineShape>()($I`GeometryEngine`) {}

/**
 * Shape of the {@link PdfBackend} port.
 *
 * **Example** (Read a page from a two-page fixture)
 *
 * ```ts
 * import type { PdfBackendShape } from "@beep/technical-drawing/TechnicalDrawing.ports"
 * import * as Effect from "effect/Effect"
 *
 * const pageText: PdfBackendShape["pageText"] = (_, page) =>
 *   Effect.succeed(page === 1 ? "Cover" : "Figure 1")
 * console.log(Effect.runSync(pageText("sheet.pdf", 2))) // Figure 1
 * ```
 *
 * @category ports
 */
export interface PdfBackendShape {
  readonly inspect: (pdfPath: string) => Effect.Effect<PdfFacts, DrawingError>
  readonly measurePage: (request: {
    readonly pdfPath: string
    readonly page: number
    readonly dpi: number
    readonly antiAlias: boolean
  }) => Effect.Effect<PageMetrics, DrawingError>
  readonly pageText: (pdfPath: string, page: number) => Effect.Effect<string, DrawingError>
  readonly svgToPdf: (
    svgPaths: ReadonlyArray<string>,
    outputPath: string,
    fonts: O.Option<SheetFonts>
  ) => Effect.Effect<void, DrawingError>
}

/**
 * PDF backend port: converts sheet SVGs into one PDF (version ≤ 1.6, fixed
 * dates), reports a PDF's structure, measures rendered pages, and reads the
 * text of one page.
 *
 * **Details**
 *
 * With `fonts`, the converter reads fonts from that one directory only and
 * binds each requested family to its resolved family, so text labels embed
 * exactly the pinned files. Without it, sheets carry no text.
 *
 * **Example** (Reference the port)
 *
 * ```ts
 * import { PdfBackend } from "@beep/technical-drawing/TechnicalDrawing.ports"
 *
 * console.log(PdfBackend)
 * ```
 *
 * @category ports
 */
export class PdfBackend extends Context.Service<PdfBackend, PdfBackendShape>()($I`PdfBackend`) {}

/**
 * Shape of the {@link MailReader} port.
 *
 * **Example** (Identify a missing approval message)
 *
 * ```ts
 * import type { MailReaderShape } from "@beep/technical-drawing/TechnicalDrawing.ports"
 * import { DrawingError } from "@beep/technical-drawing/TechnicalDrawing.errors"
 * import * as Effect from "effect/Effect"
 *
 * const authoredText: MailReaderShape["authoredText"] = (id) =>
 *   Effect.fail(DrawingError.make({ reason: "io", message: `Missing message ${id}` }))
 * console.log(Effect.runSync(Effect.flip(authoredText("reply-7"))).message) // Missing message reply-7
 * ```
 *
 * @category ports
 */
export interface MailReaderShape {
  readonly authoredText: (messageId: string) => Effect.Effect<EmailConfirmation, DrawingError>
}

/**
 * Mail reader port: one message's sender addresses and the plain-text
 * portion its sender wrote (never the quoted thread, never HTML).
 *
 * **Example** (Reference the port)
 *
 * ```ts
 * import { MailReader } from "@beep/technical-drawing/TechnicalDrawing.ports"
 *
 * console.log(MailReader)
 * ```
 *
 * @category ports
 */
export class MailReader extends Context.Service<MailReader, MailReaderShape>()($I`MailReader`) {}
