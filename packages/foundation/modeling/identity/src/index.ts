/**
 * Barrel re-exports for `@beep/identity`.
 *
 * **Example** (Make package identity ID)
 *
 * ```ts import.meta.vitest name="Make package identity ID"
 * import { make } from "@beep/identity/Id"
 *
 * const { $MyPkgId } = make("my-pkg")
 * const id = $MyPkgId.make("Service")
 * id // => "@beep/my-pkg/Service"
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */
/**
 * The identity authority, the IRI root of every declared internal namespace.
 *
 * **Example** (Read the identity authority)
 *
 * ```ts
 * import { IdentityAuthority } from "@beep/identity/Authority"
 *
 * console.log(IdentityAuthority)
 * ```
 *
 * @category constants
 */
export * from "./Authority.ts"
export * from "./Defect.ts"
/**
 * Identity system core -- composers, annotations, and branded types.
 *
 * **Example** (Compose branded package ID)
 *
 * ```ts
 * import { make } from "@beep/identity/Id"
 *
 * const { $MyPkgId } = make("my-pkg")
 * console.log($MyPkgId.make("Service"))
 * ```
 *
 * @category identifiers
 */
export * from "./Id.ts"
/**
 * RFC 3987 IRI schema.
 *
 * **Example** (Decode an RFC 3987 IRI)
 *
 * ```ts import.meta.vitest name="Decode an RFC 3987 IRI"
 * import { IRI } from "@beep/identity/Iri"
 * import * as S from "effect/Schema"
 *
 * S.decodeUnknownSync(IRI)("https://example.org/page#section") // => "https://example.org/page#section"
 * ```
 *
 * @category validation
 */
export * from "./Iri.ts"
/**
 * Turtle local names and prefixes that need no escape.
 *
 * **Example** (Check a local name)
 *
 * ```ts
 * import { isSafeLocal } from "@beep/identity/PnLocal"
 *
 * console.log(isSafeLocal("prefLabel"))
 * ```
 *
 * @category predicates
 */
export * from "./PnLocal.ts"
/**
 * Pre-built identity composers for every `@beep/*` workspace package.
 *
 * **Example** (Use prebuilt package composer)
 *
 * ```ts
 * import { $SchemaId } from "@beep/identity/packages"
 *
 * console.log($SchemaId.make("LiteralKit"))
 * ```
 *
 * @category configuration
 */
export * from "./packages.ts"
/**
 * Registry-free root composer for package-local leaves in deployed bundles.
 *
 * **Example** (Derive a leaf composer)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("schema").make("Email"))
 * ```
 *
 * @category configuration
 */
export * from "./Root.ts"
/**
 * Declared terms, namespaces, term bindings, deprecations and the term-stability snapshot.
 *
 * **Example** (Check a term local)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { TermLocal } from "@beep/identity/Term"
 *
 * console.log(S.is(TermLocal)("receipts/accepted/v2"))
 * ```
 *
 * @category models
 */
export * from "./Term.ts"
/**
 * Literal CURIE and IRI type helpers over a vocabulary shape.
 *
 * **Example** (Type a CURIE over the registry)
 *
 * ```ts
 * import type { RegistryVocab } from "@beep/identity/Registry"
 * import type { Curie } from "@beep/identity/Vocab"
 *
 * const curie: Curie<typeof RegistryVocab> = "rdfs:label"
 * console.log(curie)
 * ```
 *
 * @category type-level
 */
export * from "./Vocab.ts"
