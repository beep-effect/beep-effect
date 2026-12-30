# Intake assessment and question compatibility

The [Docket aggregate](../../../packages/intake/domain/src/Docket/Docket.aggregate.ts)
accepts the outcome of one attempt. The caller still owns scheduling, access
checks and the choice of when to retry. A provider message identifier keys
one stream. An unsuccessful attempt permits another assessment. A completed
message cannot issue a second request, even when delivery fails.

## Model checks

Run `bun run coverage` in each of `packages/intake/domain` and
`packages/intake/host`. The domain suite ran 12 tests and the host suite
ran four. Both reported full statement, branch, function and line coverage.
These figures describe the new packages only.

The [Docket tests](../../../packages/intake/domain/test/Docket.test.ts)
check a failed calendar attempt followed by a provisional entry, restore
both events in a fresh model and read the resulting status through the API.
A race between entering and dismissing a message accepts one completion.
Separate tests exercise invalid transitions directly. The Alchemy proof
checks four transition rules on the aggregate. Bounded exploration completed
three steps with a budget of 1,000 and reached both events and the rejection.

## Comparison with the existing producer

The comparison used the [existing producer](../../../packages/law-practice/use-cases/src/DocketIntake/DocketQuestions.service.ts)
and the [Intake host](../../../packages/intake/host/src/Docket/DocketQuestion.adapter.ts).
For each of the seven review reasons and five date sources, run both a
minimal and a populated message through these four February 2028 day lists.

| Candidate days in input order | Offered days | Total choices |
| --- | --- | --- |
| None | None | 2 |
| 3 | 3 | 3 |
| 3, 2, 2 | 2, 3 | 4 |
| 5, 4, 3, 2, 1 | 1, 2, 3 | 5 |

Use the same synthetic message ID, entry ID and reason on both sides.
Pass the same ordered flags, dates and optional fields to the old input and
the new request. Include all 13 flags and a multiline subject in the populated
case. Compare the legacy question text, item ID and ordered fact strings with
the host output. Compare the encoded options including labels, option IDs,
calendar titles, dates and event IDs. All 280 questions and 980 choices
matched. The host tests separately pin the first source when dates tie.

## Remaining integration

The domain submission port returns identifiers held by the receiving store
and distinguishes translation failures from storage failures. Its tests use
a local substitute. The application still publishes through its existing
ledger. Verify document references on dated facts, access checks, unresolved
imports and retry behavior through the actual store before switching callers.
