declare module "rdf-canonize" {
  export function canonize(
    input: string,
    options: {
      readonly algorithm: "RDFC-1.0";
      readonly inputFormat: "application/n-quads";
      readonly maxDeepIterations: number;
    }
  ): Promise<string>;
}
