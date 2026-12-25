import { RegistryVocab } from "@beep/identity/Registry";
import { CITO_NAMESPACE, CITO_TERMS } from "@beep/rdf/Vocab/Cito";
import { DEO_NAMESPACE, DEO_TERMS } from "@beep/rdf/Vocab/Deo";
import { DOCO_NAMESPACE, DOCO_TERMS } from "@beep/rdf/Vocab/Doco";
import { FABIO_NAMESPACE, FABIO_TERMS } from "@beep/rdf/Vocab/Fabio";
import { OA_NAMESPACE, OA_TERMS } from "@beep/rdf/Vocab/Oa";
import { PROV_NAMESPACE, PROV_TERMS } from "@beep/rdf/Vocab/Prov";
import { RDF_NAMESPACE, RDF_TERMS } from "@beep/rdf/Vocab/Rdf";
import { RDFS_NAMESPACE, RDFS_TERMS } from "@beep/rdf/Vocab/Rdfs";
import { SCHEMA_ORG_NAMESPACE, SCHEMA_ORG_TERMS } from "@beep/rdf/Vocab/SchemaOrg";
import { XSD_NAMESPACE, XSD_TERMS } from "@beep/rdf/Vocab/Xsd";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Str from "effect/String";

const vocabCases = [
  { moduleName: "Doco", namespace: DOCO_NAMESPACE, prefix: "doco", terms: DOCO_TERMS },
  { moduleName: "Deo", namespace: DEO_NAMESPACE, prefix: "deo", terms: DEO_TERMS },
  { moduleName: "Fabio", namespace: FABIO_NAMESPACE, prefix: "fabio", terms: FABIO_TERMS },
  { moduleName: "Cito", namespace: CITO_NAMESPACE, prefix: "cito", terms: CITO_TERMS },
  { moduleName: "Prov", namespace: PROV_NAMESPACE, prefix: "prov", terms: PROV_TERMS },
  { moduleName: "Oa", namespace: OA_NAMESPACE, prefix: "oa", terms: OA_TERMS },
  { moduleName: "Xsd", namespace: XSD_NAMESPACE, prefix: "xsd", terms: XSD_TERMS },
  {
    moduleName: "Rdf",
    namespace: RDF_NAMESPACE,
    prefix: "rdf",
    terms: RDF_TERMS,
  },
  {
    moduleName: "Rdfs",
    namespace: RDFS_NAMESPACE,
    prefix: "rdfs",
    terms: RDFS_TERMS,
  },
  {
    moduleName: "SchemaOrg",
    namespace: SCHEMA_ORG_NAMESPACE,
    prefix: "schema",
    terms: SCHEMA_ORG_TERMS,
  },
] as const;

const difference = (left: readonly string[], right: readonly string[]) =>
  A.sort(
    A.filter(left, (value) => !A.contains(right, value)),
    Str.Order
  );

describe("@beep/rdf vocabulary drift", () => {
  it("keeps RDF vocabulary namespace and term constants aligned with the identity registry", () => {
    for (const current of vocabCases) {
      const registry = RegistryVocab[current.prefix];
      const missingInRegistry = difference(current.terms, registry.terms);
      const missingInConstants = difference(registry.terms, current.terms);
      const driftMessage = `${current.prefix} drift against @beep/rdf/Vocab/${current.moduleName}`;

      expect(registry.iri, `${driftMessage}: namespace IRI`).toBe(current.namespace);
      expect({ missingInConstants, missingInRegistry }, `${driftMessage}: term-list divergence`).toEqual({
        missingInConstants: [],
        missingInRegistry: [],
      });
    }
  });
});
