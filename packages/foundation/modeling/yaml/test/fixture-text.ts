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

const fixtures = {
  ...import.meta.glob<string>("./fixtures/explicit-key/*.yaml", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>("./fixtures/multi-doc/*.yaml", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>("./fixtures/comment-fidelity/*.yaml", { query: "?raw", import: "default", eager: true }),
};

/**
 * The raw text of a checked-in fixture, addressed relative to `test/fixtures/`
 * (for example `"multi-doc/pnpm-lock-shape.yaml"`).
 */
export const fixtureText = (relative: string): string => O.getOrThrow(R.get(fixtures, `./fixtures/${relative}`));
