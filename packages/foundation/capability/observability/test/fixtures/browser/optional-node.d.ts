declare module "node:fs" {
  export function existsSync(path: string): boolean;
}

declare module "node:url" {
  export function fileURLToPath(url: URL): string;
  export function pathToFileURL(path: string): URL;
}

declare var process: {
  readonly arch?: string;
  readonly getBuiltinModule?: {
    (id: "node:fs"): typeof import("node:fs");
    (id: "node:url"): typeof import("node:url");
  };
  readonly platform?: string;
};
