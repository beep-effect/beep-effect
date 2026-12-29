// oxlint-disable-next-line typescript/no-explicit-any -- Node's own types must stay out of the browser program. Owner: @beep/observability. Exit: @beep/utils reads Node without naming its types.
type UntypedNodeValue = any;

declare module "node:fs" {
  const fs: UntypedNodeValue;
  namespace fs {
    type Dirent = UntypedNodeValue;
    type Stats = UntypedNodeValue;
  }
  export = fs;
}

declare module "node:path";

declare module "node:url";

declare namespace NodeJS {
  type ErrnoException = Error & { readonly code?: string; readonly syscall?: string };
}

declare var process: {
  readonly arch?: string;
  readonly getBuiltinModule?: (id: string) => UntypedNodeValue;
  readonly platform?: string;
};
