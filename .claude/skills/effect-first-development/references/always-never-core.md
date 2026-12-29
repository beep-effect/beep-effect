# Validate each segment

Use [schema checks](../../../../docs/standards/schema-first.md) to enforce a
constraint everywhere a value enters the system. For example, check each
segment when splitting a topic rather than discarding empty segments.

```ts
import * as A from "effect/Array"
import * as S from "effect/Schema"
import * as Str from "effect/String"

const validSegment = S.is(S.NonEmptyString)
export const TopicName = S.NonEmptyString.check(
  S.makeFilter((text) => A.every(Str.split(text, ":"), validSegment), {
    identifier: "NamedSegments",
    title: "Named segments",
    description: "Every segment has a name.",
    message: "Give each segment a name."
  })
)
```
