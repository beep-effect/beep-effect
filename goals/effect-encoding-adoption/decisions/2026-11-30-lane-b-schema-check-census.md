---
title: "Lane B accepts +2657 schema check-census instantiations"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
pullRequest: 3701
reversal: "Return @beep/schema Xml to fast-xml-parser and re-run check-census --write-baseline"
---

The strict `@beep/schema` check-census row grows from 389808 to 392465 instantiations (+2657, types +1076) against the baseline main measured at 7bb668d because `Xml.ts` now decodes through `effect/encoding/Xml` and `effect/Stream`. Measured locally: the Stream/Xml decode accounts for about 1514 and the `Match.valueTags` event dispatch, which the native-runtime law requires instead of a `switch`, for about 1143. No form of the migration stays within the 32-instantiation noise floor, and lane B's rulings require Effect Xml here, so the growth is accepted and `standards/check-census.regression-baseline.jsonc` is re-measured with `check-census --write-baseline` at the lane head. The other rows are unchanged, except `@beep/repo-cli` (+42030, inside its 10% band), whose re-measure also resets its cumulative band.
