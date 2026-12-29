import * as A from "effect/Array";
import * as P from "effect/Predicate";
import * as R from "effect/Record";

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
