/** Options for an eager, raw-text glob import. */
interface RawGlobOptions {
  readonly eager: true;
  readonly import: "default";
  readonly query: "?raw";
}

interface ImportMeta {
  glob<T>(pattern: string | ReadonlyArray<string>, options: RawGlobOptions): Record<string, T>;
  /** A lazy glob: Vite resolves the matching paths at transform time and loads no module until called. */
  glob(pattern: string | ReadonlyArray<string>): Record<string, () => Promise<unknown>>;
}
