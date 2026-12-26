import * as O from "effect/Option";
import * as R from "effect/Record";

interface RawGlobOptions {
  readonly eager: true;
  readonly import: "default";
  readonly query: "?raw";
}

declare global {
  interface ImportMeta {
    glob<T>(pattern: string, options: RawGlobOptions): Record<string, T>;
  }
}

const fixtures = import.meta.glob<string>("../fixtures/*.json", { query: "?raw", import: "default", eager: true });

/** The text of one fixture file under `test/fixtures/`. */
export const fixtureText = (name: string): string => O.getOrThrow(R.get(fixtures, `../fixtures/${name}`));
