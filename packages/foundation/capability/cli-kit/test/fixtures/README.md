# Fixtures

## `stdin-gate.mjs`

A program that reads its standard input through `CliRuntime.main`. `CliStdin.test.ts` runs it in a real process.

## `register-ts.mjs`

The loader hook that lets the child process import the package's TypeScript source.
