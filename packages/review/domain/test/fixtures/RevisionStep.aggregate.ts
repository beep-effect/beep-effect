import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { NumberedJudgment, advance, nextRevision } from "@beep/review-domain/ReviewBatch/ReviewBatch.state"
import * as VerdictRecorded from "@beep/review-domain/ReviewBatch/events/VerdictRecorded.event"

const Counter = S.Struct({
  itemId: S.NonEmptyString,
  revision: NumberedJudgment.fields.revision
})

class Observe extends Domain.Command("Observe", {
  input: NumberedJudgment.fields,
  events: [VerdictRecorded.Event],
  rejects: []
}) {}

export class RevisionStep extends Domain.Aggregate("RevisionStep", {
  id: S.String,
  state: Counter,
  initial: { itemId: "x", revision: 1 },
  commands: [Observe],
  keyOf: (command) => command.judgment.batchId,
  decide: {
    Observe: (_, command) => [VerdictRecorded.Event.make({ judgment: command.judgment, revision: command.revision })]
  },
  evolve: {
    VerdictRecorded: (before, event) => {
      const rows = advance({ revisions: [before], row: event })
      return rows[0]
    }
  },
  transitions: {
    KeepsMaximum: ({ before, after, command }) => {
      const same = before.itemId === command.judgment.itemId
      const expected = same && command.revision > before.revision ? command.revision : before.revision
      return after.itemId === before.itemId && after.revision === expected
    },
    AllocatesSuccessor: ({ before, command }) => {
      const itemId = command.judgment.itemId
      const current = itemId === before.itemId ? before.revision : 0
      const next = nextRevision({ revisions: [before], itemId })
      return current === 9007199254740991 ? O.isNone(next) : O.isSome(next) && next.value === current + 1
    },
    AppendsSelectedItem: ({ before, command }) => {
      const rows = advance({ revisions: [before], row: command })
      const itemId = command.judgment.itemId
      if (before.itemId === itemId) return rows.length === 1
      return rows.length === 2 && rows[1]?.itemId === itemId && rows[1]?.revision === command.revision
    }
  }
}) {}
