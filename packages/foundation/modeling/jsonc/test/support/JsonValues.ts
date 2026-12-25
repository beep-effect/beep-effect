import { Jsonc, JsoncParseOptions } from "@beep/jsonc/Jsonc";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";

export const decodeJson = S.decodeUnknownEffect(S.Json);
export const jsonEquivalent = S.toEquivalence(S.Json);
export const commentsRejected = JsoncParseOptions.make({ disallowComments: true });

export const parseJson = Effect.fnUntraced(function* (text: string, options?: JsoncParseOptions) {
  const parsed1 = yield* Jsonc.parse(text, options);
  return yield* decodeJson(parsed1);
});

export const members = (value: unknown): ReadonlyArray<readonly [string, unknown]> => {
  if (A.isArray(value)) {
    return A.map(value, (item, index): readonly [string, unknown] => [String(index), item]);
  }
  return P.isObject(value) ? R.toEntries(value) : A.empty();
};

export const reverseKeys = (value: unknown): unknown => {
  if (A.isArray(value)) {
    return A.map(value, (item) => reverseKeys(item));
  }
  if (P.isObject(value)) {
    return R.fromEntries(
      A.reverse(A.map(R.toEntries(value), ([key, item]): readonly [string, unknown] => [key, reverseKeys(item)]))
    );
  }
  return value;
};
