/**
 * HTTP routes for the API documentation catalog.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { escapeHtml } from "@beep/utils/Html";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as HttpApiScalar from "effect/http-api/HttpApiScalar";
import * as OpenApi from "effect/http-api/OpenApi";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as S from "effect/Schema";
import { ApiAudience } from "./Catalog.models.ts";
import { Catalog, resolveCatalogSpecPath } from "./Catalog.ts";
import type { CatalogEntry, CatalogSlug, CatalogSource, SpecFormat } from "./Catalog.models.ts";

/**
 * **Example** (Wrap a failed operation)
 *
 * ```ts import.meta.vitest name="Wrap a failed operation"
 * import { DocsRoutesOperationError } from "@beep/api-docs/src/Docs.routes"
 *
 * new DocsRoutesOperationError({ cause: "spec missing" })._tag // => "DocsRoutesOperationError"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DocsRoutesOperationError extends S.TaggedError<
  DocsRoutesOperationError,
  { readonly brand: unique symbol }
>()(
  "DocsRoutesOperationError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "A failed external operation in Docs.routes.ts." }
) {}

const apiBasePath = (slug: CatalogSlug): `/${string}` => `/apis/${slug}`;
const docsPath = (slug: CatalogSlug): `/${string}` => `${apiBasePath(slug)}/docs`;
const SCALAR_SCRIPT_PATH = "/assets/scalar-api-reference-1.81.0.js";
const ScalarScriptModuleUrl = new URL(
  "./internal/httpApiScalar.js",
  import.meta.resolve("effect/http-api/HttpApiScalar")
);
const ScalarScriptModule = S.Struct({ javascript: S.String });
const decodeScalarScriptModule = S.decodeUnknownEffect(ScalarScriptModule);
const SPEC_DOCS_SECURITY_HEADERS = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https: http:; base-uri 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

const rawSpecPath = (entry: CatalogEntry): HttpRouter.PathInput =>
  Match.value(entry.source).pipe(
    Match.tag("ContractSource", (): HttpRouter.PathInput => `${apiBasePath(entry.meta.slug)}/openapi.json`),
    Match.tag(
      "SpecSource",
      (source): HttpRouter.PathInput => `${apiBasePath(entry.meta.slug)}/openapi.${source.format}`
    ),
    Match.exhaustive
  );

const docsLink = (entry: CatalogEntry): string =>
  Match.value(entry.source).pipe(
    Match.tag("ContractSource", () => `<a href="${docsPath(entry.meta.slug)}">docs UI</a>`),
    Match.tag("SpecSource", (source) =>
      Match.value(source.dialect).pipe(
        Match.when("json-schema-2020-12", () => ""),
        Match.orElse(() => `<a href="${docsPath(entry.meta.slug)}">docs UI</a>`)
      )
    ),
    Match.exhaustive
  );

const renderEntry = (entry: CatalogEntry): string => `<article>
  <h3>${escapeHtml(entry.meta.title)}</h3>
  <code>${entry.meta.slug}</code>
  <p>${escapeHtml(entry.meta.description)}</p>
  <nav>${docsLink(entry)}<a href="${rawSpecPath(entry)}">raw spec</a></nav>
</article>`;

const renderEntries = (entries: ReadonlyArray<CatalogEntry>): string => A.join(A.map(entries, renderEntry), "\n");

const indexHtml = (): string => {
  const served = A.filter(Catalog, (entry) => ApiAudience.is.served(entry.meta.audience));
  const consumed = A.filter(Catalog, (entry) => ApiAudience.is.consumed(entry.meta.audience));

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>beep API docs</title>
    <style>
      :root { color-scheme: dark; font-family: ui-sans-serif, system-ui, sans-serif; background: #07130d; color: #d9fbe7; }
      body { max-width: 72rem; margin: 0 auto; padding: 3rem 1.5rem 5rem; }
      header { margin-bottom: 3rem; }
      h1, h2, h3 { color: #75f0a7; }
      h1 { margin-bottom: .5rem; font-size: clamp(2rem, 6vw, 4rem); }
      h2 { margin-top: 3rem; padding-bottom: .6rem; border-bottom: 1px solid #24543a; }
      section > div { display: grid; grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr)); gap: 1rem; }
      article { padding: 1.2rem; border: 1px solid #24543a; border-radius: .75rem; background: #0b1d13; }
      article h3 { margin: 0 0 .45rem; }
      article p { min-height: 4.5rem; line-height: 1.5; color: #b8d8c4; }
      code { color: #97d7ae; }
      nav { display: flex; gap: 1rem; }
      a { color: #75f0a7; text-underline-offset: .2rem; }
      a:hover { color: #b8ffcf; }
    </style>
  </head>
  <body>
    <header>
      <h1>beep API docs</h1>
      <p>HttpApi contracts and committed specifications in one local catalog.</p>
    </header>
    <main>
      <section>
        <h2>APIs we serve</h2>
        <div>${renderEntries(served)}</div>
      </section>
      <section>
        <h2>APIs we consume</h2>
        <div>${renderEntries(consumed)}</div>
      </section>
    </main>
  </body>
</html>`;
};

const contentType = Match.type<SpecFormat>().pipe(
  Match.when("json", () => "application/json"),
  Match.when("yaml", () => "application/yaml"),
  Match.exhaustive
);

const readSpecResponse = Effect.fn("ApiDocs.readSpecResponse")(function* (
  source: Extract<CatalogSource, { readonly _tag: "SpecSource" }>
) {
  const fs = yield* FileSystem.FileSystem;
  const absolutePath = yield* resolveCatalogSpecPath(source.specPath);
  const bytes = yield* fs.readFile(absolutePath);
  return HttpServerResponse.uint8Array(bytes, { contentType: contentType(source.format) });
});

const readScalarScriptResponse = Effect.fn("ApiDocs.readScalarScriptResponse")(function* () {
  const scalarScriptModule = yield* Effect.tryPromise({
    try: () => import(ScalarScriptModuleUrl.href),
    catch: (cause) => DocsRoutesOperationError.make({ cause }),
  }).pipe(Effect.flatMap(decodeScalarScriptModule));
  return HttpServerResponse.text(scalarScriptModule.javascript, {
    contentType: "text/javascript; charset=utf-8",
    headers: {
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
});

const specDocsHtml = (entry: CatalogEntry): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(entry.meta.title)}</title>
  </head>
  <body>
    <script id="api-reference" data-url="${rawSpecPath(entry)}"></script>
    <script src="${SCALAR_SCRIPT_PATH}"></script>
  </body>
</html>`;

const specDocsResponse = (entry: CatalogEntry): HttpServerResponse.HttpServerResponse =>
  pipe(entry, specDocsHtml, HttpServerResponse.html, HttpServerResponse.setHeaders(SPEC_DOCS_SECURITY_HEADERS));

const contractLayer = (entry: CatalogEntry, source: Extract<CatalogSource, { readonly _tag: "ContractSource" }>) =>
  source.withApi((api) =>
    Layer.merge(
      HttpApiScalar.layer(api, { path: docsPath(entry.meta.slug) }),
      HttpRouter.add("GET", rawSpecPath(entry), api.pipe(OpenApi.fromApi, HttpServerResponse.jsonUnsafe))
    )
  );

const specLayer = (entry: CatalogEntry, source: Extract<CatalogSource, { readonly _tag: "SpecSource" }>) => {
  const rawRoute = HttpRouter.add("GET", rawSpecPath(entry), readSpecResponse(source));
  const docsRoute = Match.value(source.dialect).pipe(
    Match.when("json-schema-2020-12", () => Layer.empty),
    Match.orElse(() => HttpRouter.add("GET", docsPath(entry.meta.slug), specDocsResponse(entry)))
  );

  return Layer.merge(rawRoute, docsRoute);
};

const entryLayer = (entry: CatalogEntry) =>
  Match.value(entry.source).pipe(
    Match.tag("ContractSource", (source) => contractLayer(entry, source)),
    Match.tag("SpecSource", (source) => specLayer(entry, source)),
    Match.exhaustive
  );

const IndexRoute = HttpRouter.add("GET", "/", HttpServerResponse.html(indexHtml()));
const ScalarScriptRoute = HttpRouter.add("GET", SCALAR_SCRIPT_PATH, readScalarScriptResponse());

/**
 * Router layer for the catalog index, Scalar documentation pages, and raw specifications.
 *
 * **Details**
 *
 * Routes are mounted directly at `/`, `/apis/:slug`, and the versioned
 * `/assets/scalar-api-reference-<version>.js` path. Callers must not add an API
 * prefix before merging the layer because doing so would also break the
 * same-origin Scalar asset URL embedded in committed-spec pages.
 *
 * **Example** (Inspect the route layer)
 *
 * ```ts
 * import { CatalogRoutes } from "@beep/api-docs/src/Docs.routes"
 * import * as Layer from "effect/Layer";
 * console.log(Layer.isLayer(CatalogRoutes)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const CatalogRoutes = Layer.mergeAll(IndexRoute, ScalarScriptRoute, ...A.map(Catalog, entryLayer));
