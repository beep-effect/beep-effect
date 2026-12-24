import { OntologyAssemblyError } from "@beep/ontology";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const expectDeclaredEquivalence = <A>(same: (self: A, that: A) => boolean, first: A, second: A, different: A) => {
  pipe(same(first, second), assertTrue);
  pipe(same(first, different), assertFalse);
};

describe("ontology modeling tagged-error declared equivalence", () => {
  it("compares OntologyAssemblyError by declared fields", () => {
    const same = S.toEquivalence(OntologyAssemblyError);
    const first = OntologyAssemblyError.make({
      reason: "unknownTerm",
      message: "Unknown predicate term.",
      term: O.none(),
      field: O.none(),
      identifier: O.none(),
      subjectIri: O.none(),
      objectIri: O.none(),
    });
    const second = OntologyAssemblyError.make({
      reason: "unknownTerm",
      message: "Unknown predicate term.",
      term: O.none(),
      field: O.none(),
      identifier: O.none(),
      subjectIri: O.none(),
      objectIri: O.none(),
    });
    const different = OntologyAssemblyError.make({
      reason: "unknownTerm",
      message: "Unknown object term.",
      term: O.none(),
      field: O.none(),
      identifier: O.none(),
      subjectIri: O.none(),
      objectIri: O.none(),
    });

    expectDeclaredEquivalence(same, first, second, different);
  });
});
