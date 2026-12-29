import * as NodeOS from "node:os"

import * as NodePathLayer from "@effect/platform-node/NodePath"
import { addEqualityTesters } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import { identity } from "effect/Function"
import * as Glob from "effect/Glob"
import * as MutableHashSet from "effect/MutableHashSet"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { micromark } from "micromark"
import { gfm, gfmHtml } from "micromark-extension-gfm"

import { parseFcSeed } from "@beep/test-runner/FastCheckRuns"
import { A, O, P, R } from "@beep/utils"

const NodePath = Effect.runSync(Effect.provide(Path.Path, NodePathLayer.layer))
const NodeFS = process.getBuiltinModule("node:fs")
const NodeHttp = process.getBuiltinModule("node:http")
const NodeStream = process.getBuiltinModule("node:stream")
const NodeChildProcess = process.getBuiltinModule("node:child_process")
const NodeCrypto = process.getBuiltinModule("node:crypto")

type IncomingMessage = InstanceType<typeof NodeHttp.IncomingMessage>
type ServerResponse = InstanceType<typeof NodeHttp.ServerResponse>
type Server = InstanceType<typeof NodeHttp.Server>

const UnknownJson = S.fromJsonString(S.Unknown)

// Node 26 exposes a configurable experimental `localStorage` getter even when
// no `--localstorage-file` was supplied. Vitest consequently sees the property
// as already present and does not install jsdom's working implementation, while
// reading Node's getter yields `undefined` and emits an ExperimentalWarning.
// Replace that distinct non-enumerable Node descriptor with an isolated
// in-memory Web Storage before any browser-facing module evaluates.
interface WebStorageShim {
  clear(): void
  getItem(key: string): string | null
  key(index: number): string | null
  readonly length: number
  removeItem(key: string): void
  setItem(key: string, value: string): void
}

const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
if (
  P.hasProperty(globalThis, "window") &&
  typeof globalThis.Bun === "undefined" &&
  localStorageDescriptor?.get !== undefined &&
  localStorageDescriptor.enumerable === false
) {
  const values = new Map<string, string>()
  const localStorage: WebStorageShim = {
    get length(): number {
      return values.size
    },
    clear: (): void => values.clear(),
    getItem: (key): string | null => values.get(key) ?? null,
    key: (index): string | null => Array.from(values.keys())[index] ?? null,
    removeItem: (key): void => {
      values.delete(key)
    },
    setItem: (key, value): void => {
      values.set(key, String(value))
    }
  }
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: localStorage
  })
}

addEqualityTesters()

// Never read config here through the default ConfigProvider: this file runs in every test worker,
// the default provider is built once from the environment at its first use, and a test that stubs a
// variable afterwards (vi.stubEnv) would read the old environment. Keep the provider of its own.
const seedForPropertiesWithoutOptions = Config.String("BEEP_FC_SEED").pipe(
  Config.option,
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()),
  Effect.runSync,
  O.getOrUndefined,
  parseFcSeed
)
if (O.isSome(seedForPropertiesWithoutOptions)) {
  const seed = seedForPropertiesWithoutOptions.value
  Arbitrary.configureGlobal({ check: { seed }, sample: { seed } })
}

type BunFileShim = {
  readonly arrayBuffer: () => Promise<ArrayBuffer>
  readonly json: () => Promise<unknown>
  readonly text: () => Promise<string>
}

type BunServeOptions = {
  readonly fetch: (request: Request, server: ReturnType<BunTestShim["serve"]>) => Promise<Response> | Response
  readonly hostname?: string
  readonly unix?: string
  readonly port?: number
  readonly maxRequestBodySize?: number
}

type BunMarkdownOptions = {
  readonly tagFilter?: boolean
}

type BunGlobScanOptions = {
  readonly absolute?: boolean
  readonly cwd?: string
  readonly dot?: boolean
  readonly onlyFiles?: boolean
}

type BunSpawnSyncOptions = {
  readonly cwd?: string
  readonly env?: NodeJS.ProcessEnv
  readonly stdin?: "ignore" | "inherit" | "pipe" | string | Uint8Array
  readonly stderr?: "ignore" | "inherit" | "pipe"
  readonly stdout?: "ignore" | "inherit" | "pipe"
}

type BunSpawnSyncObject = BunSpawnSyncOptions & {
  readonly cmd: ReadonlyArray<string>
}

type BunTestShim = {
  readonly CryptoHasher: new (algorithm: string, hmacKey?: string | Uint8Array) => CryptoHasherShim
  readonly Glob: new (pattern: string) => object
  readonly JSONL: {
    readonly parseChunk: (content: string) => {
      readonly done: boolean
      readonly error: null | {
        readonly message: string
      }
      readonly read: number
      readonly values: ReadonlyArray<unknown>
    }
  }
  readonly env: NodeJS.ProcessEnv
  readonly file: (path: string | URL) => BunFileShim
  readonly markdown: {
    readonly html: (content: string, options?: BunMarkdownOptions) => string
  }
  readonly shimPortLockDirectory: string
  readonly serve: (options: BunServeOptions) => {
    readonly hostname: string
    readonly port: number | undefined
    readonly reload: (options: Pick<BunServeOptions, "fetch">) => void
    readonly stop: (force?: boolean) => Promise<void>
  }
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly spawn: (
    commandOrOptions: BunSpawnSyncObject | ReadonlyArray<string>,
    options?: BunSpawnSyncOptions
  ) => {
    readonly exited: Promise<number>
    readonly stderr: ReturnType<typeof NodeStream.Readable.toWeb> | undefined
    readonly stdout: ReturnType<typeof NodeStream.Readable.toWeb> | undefined
  }
  readonly spawnSync: (
    commandOrOptions: BunSpawnSyncObject | ReadonlyArray<string>,
    options?: BunSpawnSyncOptions
  ) => {
    readonly exitCode: number
    readonly signalCode: NodeJS.Signals | null
    readonly stderr: Buffer
    readonly stdout: Buffer
    readonly success: boolean
  }
  readonly stderr: typeof process.stderr
  readonly stdout: typeof process.stdout
  readonly write: (destination: NodeJS.WritableStream | string | URL, input: unknown) => Promise<number>
}

const isObject = (value: unknown): value is object => P.isObjectKeyword(value) && P.isNotNull(value)
const hasFunctionProperty = (value: unknown, key: string): boolean =>
  isObject(value) && typeof Reflect.get(value, key) === "function"

const isBunTestShim = (value: unknown): value is BunTestShim =>
  isObject(value) &&
  A.every(["CryptoHasher", "file", "serve", "sleep", "spawn", "spawnSync", "write"], (key) =>
    hasFunctionProperty(value, key)
  ) &&
  A.every(["Glob", "JSONL", "env", "markdown"], (key) => P.hasProperty(value, key))

const stdioMode = (mode: BunSpawnSyncOptions["stdout"]): "ignore" | "inherit" | "pipe" => mode ?? "pipe"

const normalizeSpawnInput = (
  commandOrOptions: BunSpawnSyncObject | ReadonlyArray<string>,
  options: BunSpawnSyncOptions | undefined
): {
  readonly args: ReadonlyArray<string>
  readonly command: string
  readonly options: BunSpawnSyncOptions
} => {
  if (P.hasProperty(commandOrOptions, "cmd")) {
    const [command = "", ...args] = commandOrOptions.cmd
    return { args, command, options: commandOrOptions }
  }

  const [command = "", ...args] = commandOrOptions
  return { args, command, options: options ?? {} }
}

const spawnSync = (commandOrOptions: BunSpawnSyncObject | ReadonlyArray<string>, options?: BunSpawnSyncOptions) => {
  const normalized = normalizeSpawnInput(commandOrOptions, options)
  const stdin = normalized.options.stdin
  const stdinIsMode = stdin === "ignore" || stdin === "inherit" || stdin === "pipe"
  const result = NodeChildProcess.spawnSync(normalized.command, [...normalized.args], {
    cwd: normalized.options.cwd,
    env: normalized.options.env,
    input: stdinIsMode ? undefined : stdin,
    stdio: [stdinIsMode ? stdin : "pipe", stdioMode(normalized.options.stdout), stdioMode(normalized.options.stderr)]
  })
  const exitCode = result.status ?? (result.signal === null ? 0 : 1)

  return {
    exitCode,
    signalCode: result.signal,
    stderr: Buffer.isBuffer(result.stderr) ? result.stderr : Buffer.alloc(0),
    stdout: Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.alloc(0),
    success: exitCode === 0
  } as const
}

const spawn = (commandOrOptions: BunSpawnSyncObject | ReadonlyArray<string>, options?: BunSpawnSyncOptions) => {
  const normalized = normalizeSpawnInput(commandOrOptions, options)
  const child = NodeChildProcess.spawn(normalized.command, [...normalized.args], {
    cwd: normalized.options.cwd,
    env: normalized.options.env,
    stdio: ["ignore", stdioMode(normalized.options.stdout), stdioMode(normalized.options.stderr)]
  })

  return {
    stderr: child.stderr === null ? undefined : NodeStream.Readable.toWeb(child.stderr),
    stdout: child.stdout === null ? undefined : NodeStream.Readable.toWeb(child.stdout),
    exited: Effect.runPromise(
      Effect.callback<number, Error>((resume) => {
        child.once("error", (error) => resume(Effect.fail(error)))
        child.once("exit", (code, signal) => resume(Effect.succeed(code ?? (signal === null ? 0 : 1))))
      })
    )
  } as const
}

const bufferToArrayBuffer = (buffer: Buffer): ArrayBuffer => {
  const arrayBuffer = new ArrayBuffer(buffer.byteLength)
  new Uint8Array(arrayBuffer).set(buffer)
  return arrayBuffer
}

const file = (path: string | URL): BunFileShim => ({
  arrayBuffer: () => NodeFS.promises.readFile(path).then(bufferToArrayBuffer),
  json: () =>
    NodeFS.promises
      .readFile(path, "utf8")
      .then((text) => Result.getOrThrowWith(S.decodeResult(UnknownJson)(text), identity)),
  text: () => NodeFS.promises.readFile(path, "utf8")
})

const writeFailure = (cause: unknown) => ({ _tag: "BunWriteFailure", cause }) as const

const writeInput = Effect.fnUntraced(function* (input: unknown) {
  if (typeof input === "string") return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  if (input instanceof Blob) {
    const data = yield* Effect.tryPromise({ try: () => input.arrayBuffer(), catch: writeFailure })
    return new Uint8Array(data)
  }
  return String(input)
})

const write = (destination: NodeJS.WritableStream | string | URL, input: unknown): Promise<number> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const data = yield* writeInput(input)
      if (typeof destination === "string" || destination instanceof URL) {
        yield* Effect.tryPromise({ try: () => NodeFS.promises.writeFile(destination, data), catch: writeFailure })
      } else {
        destination.write(data)
      }
      return typeof data === "string" ? Buffer.byteLength(data) : data.byteLength
    }).pipe(Effect.result)
  ).then((result) => Result.getOrThrowWith(result, (error) => error.cause))

const responseHeaders = (response: Response): Record<string, string> => {
  const headers: Record<string, string> = {}
  response.headers.forEach((value, key) => {
    headers[key] = value
  })
  return headers
}

const appendRequestHeader = (headers: Headers, key: string, value: string | readonly string[] | undefined): void => {
  if (P.isUndefined(value)) {
    return
  }
  if (P.isString(value)) {
    headers.set(key, value)
    return
  }
  for (const item of value) {
    headers.append(key, item)
  }
}

const requestHeaders = (messageHeaders: NodeJS.Dict<string | readonly string[]>): Headers => {
  const headers = new Headers()
  for (const [key, value] of R.toEntries(messageHeaders)) {
    appendRequestHeader(headers, key, value)
  }
  return headers
}

const errorMessage = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

const toFetchRequest = (request: IncomingMessage, chunks: ReadonlyArray<Buffer>, fallbackHost: string): Request => {
  const url = `http://${request.headers.host ?? fallbackHost}${request.url ?? "/"}`
  const method = request.method ?? "GET"
  const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks)
  return new Request(url, {
    ...(P.isUndefined(body) ? {} : { body }),
    headers: requestHeaders(request.headers),
    method
  })
}

// Bun.serve binds before it returns, so its `port` is the bound port. node:http binds
// asynchronously, so the shim names the port before it listens, and BunHttpServer reads it at
// once. A random port inside the kernel's ephemeral range (32768 and up on Linux) could lose that
// bind after `serve` returned; the caller's requests then reached whichever process held the port.
// Port 0 therefore draws from below the ephemeral range, where no outgoing socket or port-0 bind
// lands, and each port is reserved across test processes by an exclusive lock file naming its
// owner, removed when the server stops or the process exits.
const shimPortFloor = 20_000
const shimPortCount = 12_000
const shimPortLockDirectory = NodePath.join(NodeOS.tmpdir(), "beep-vitest-bun-serve-ports")
const evaluationShimPorts = MutableHashSet.empty<number>()
const shimPortCleanupKey = Symbol.for("@beep/vitest/BunServePortCleanup")
const processShimPortLockPaths = (() => {
  const existing: unknown = Reflect.get(process, shimPortCleanupKey)
  if (MutableHashSet.isMutableHashSet<string>(existing)) return existing
  const locks = MutableHashSet.empty<string>()
  Reflect.set(process, shimPortCleanupKey, locks)
  process.once("exit", () => {
    for (const lock of locks) NodeFS.rmSync(lock, { force: true })
    MutableHashSet.clear(locks)
  })
  return locks
})()
let nextShimPortOffset = NodeCrypto.randomInt(shimPortCount)

const shimPortLockPath = (port: number): string => NodePath.join(shimPortLockDirectory, `${port}.lock`)

const errnoCode = (cause: unknown): unknown =>
  P.isError(cause) && P.hasProperty(cause, "code") ? cause.code : undefined

// EPERM still means the process exists; only ESRCH proves the owner is gone.
const isLiveProcess = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (cause) {
    return errnoCode(cause) !== "ESRCH"
  }
}

const linkPidFileAsShimPortLock = (port: number): boolean => {
  const staging = NodePath.join(shimPortLockDirectory, `${port}.${process.pid}.${NodeCrypto.randomUUID()}.tmp`)
  NodeFS.writeFileSync(staging, `${process.pid}`)
  try {
    NodeFS.linkSync(staging, shimPortLockPath(port))
    return true
  } catch (cause) {
    if (errnoCode(cause) !== "EEXIST") throw cause
    return false
  } finally {
    NodeFS.rmSync(staging, { force: true })
  }
}

// Each reclaimer holds a hard link to the inode it inspected. Only a canonical lock with exactly
// that one extra link can be removed: another live reclaimer's link prevents both from winning.
// Keeping the link through publication also protects a new owner's lock from a late stale unlink.
const pruneAbandonedShimPortLinks = (port: number): void => {
  for (const name of NodeFS.readdirSync(shimPortLockDirectory)) {
    if (!Str.startsWith(`${port}.`)(name) || !(Str.endsWith(".tmp")(name) || Str.endsWith(".reap")(name))) continue
    const owner = Number(Str.split(name, ".")[1])
    if (Number.isInteger(owner) && owner > 0 && !isLiveProcess(owner)) {
      NodeFS.rmSync(NodePath.join(shimPortLockDirectory, name), { force: true })
    }
  }
}

const reclaimAbandonedShimPort = (port: number, intent: string): boolean => {
  const owner = Number.parseInt(NodeFS.readFileSync(intent, "utf8"), 10)
  if (Number.isInteger(owner) && isLiveProcess(owner)) return false
  pruneAbandonedShimPortLinks(port)
  const inspected = NodeFS.statSync(intent)
  const canonical = shimPortLockPath(port)
  let current: typeof inspected
  try {
    current = NodeFS.statSync(canonical)
  } catch (cause) {
    if (errnoCode(cause) === "ENOENT") return linkPidFileAsShimPortLock(port)
    throw cause
  }
  if (current.dev !== inspected.dev || current.ino !== inspected.ino || current.nlink !== 2) return false
  NodeFS.rmSync(canonical, { force: true })
  return linkPidFileAsShimPortLock(port)
}

const lockShimPort = (port: number): boolean => {
  if (linkPidFileAsShimPortLock(port)) return true
  const intent = NodePath.join(shimPortLockDirectory, `${port}.${process.pid}.${NodeCrypto.randomUUID()}.reap`)
  try {
    NodeFS.linkSync(shimPortLockPath(port), intent)
  } catch (cause) {
    if (errnoCode(cause) === "ENOENT") return linkPidFileAsShimPortLock(port)
    throw cause
  }
  try {
    return reclaimAbandonedShimPort(port, intent)
  } finally {
    NodeFS.rmSync(intent, { force: true })
  }
}

const shimProcNetTcpTables = ["/proc/net/tcp", "/proc/net/tcp6"] as const
const shimTcpListenState = "0A"

const readProcNetTcpRows = (table: string): ReadonlyArray<string> => {
  try {
    return A.drop(Str.split("\n")(NodeFS.readFileSync(table, "utf8")), 1)
  } catch {
    return []
  }
}

const listeningPortOfRow = (row: string): O.Option<number> => {
  const fields = A.filter(Str.split(/\s+/)(Str.trim(row)), Str.isNonEmpty)
  const localAddress = fields[1]
  if (fields[3] !== shimTcpListenState || localAddress === undefined) return O.none()
  return Str.lastIndexOf(":")(localAddress).pipe(
    O.map((separator) => Number.parseInt(Str.slice(separator + 1)(localAddress), 16)),
    O.filter(Number.isInteger)
  )
}

const listeningTcpPorts = (): MutableHashSet.MutableHashSet<number> =>
  MutableHashSet.fromIterable(
    A.getSomes(A.map(A.flatMap(shimProcNetTcpTables, readProcNetTcpRows), listeningPortOfRow))
  )

const claimShimPort = (): number => {
  NodeFS.mkdirSync(shimPortLockDirectory, { recursive: true })
  const portsHeldOutsideShimLocks = listeningTcpPorts()
  for (let attempt = 0; attempt < shimPortCount; attempt++) {
    const offset = (nextShimPortOffset + attempt) % shimPortCount
    const port = shimPortFloor + offset
    if (MutableHashSet.has(portsHeldOutsideShimLocks, port)) continue
    if (lockShimPort(port)) {
      nextShimPortOffset = (offset + 1) % shimPortCount
      MutableHashSet.add(evaluationShimPorts, port)
      MutableHashSet.add(processShimPortLockPaths, shimPortLockPath(port))
      return port
    }
  }
  throw new Error(
    `Bun.serve shim: every port in ${shimPortFloor}-${shimPortFloor + shimPortCount - 1} is reserved (${shimPortLockDirectory})`
  )
}

const releaseShimPort = (port: number): void => {
  if (!MutableHashSet.has(evaluationShimPorts, port)) return
  MutableHashSet.remove(evaluationShimPorts, port)
  MutableHashSet.remove(processShimPortLockPaths, shimPortLockPath(port))
  NodeFS.rmSync(shimPortLockPath(port), { force: true })
}

const listenPort = (requestedPort: number | undefined): number =>
  requestedPort === undefined || requestedPort === 0 ? claimShimPort() : requestedPort

const collectRequestBody = (
  request: IncomingMessage,
  response: ServerResponse,
  limit: number | undefined,
  onBody: (chunks: ReadonlyArray<Buffer>) => void
): void => {
  const chunks: Array<Buffer> = []
  let size = 0
  request.on("data", (chunk: Buffer) => {
    size += chunk.byteLength
    if (size > (limit ?? Number.POSITIVE_INFINITY)) {
      chunks.length = 0
      response.writeHead(413)
      response.end()
      request.destroy()
    } else chunks.push(chunk)
  })
  request.on("end", () => {
    if (!request.destroyed) onBody(chunks)
  })
}

const respondToRequest = (
  request: IncomingMessage,
  response: ServerResponse,
  chunks: ReadonlyArray<Buffer>,
  handle: ReturnType<BunTestShim["serve"]>,
  handler: BunServeOptions["fetch"]
): Promise<void> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fallbackHost = handle.port === undefined ? "localhost" : `${handle.hostname}:${handle.port}`
      const fetchRequest = toFetchRequest(request, chunks, fallbackHost)
      const result = yield* Effect.promise(() => Promise.resolve(handler(fetchRequest, handle)))
      response.writeHead(result.status, responseHeaders(result))
      const body = yield* Effect.promise(() => result.arrayBuffer())
      response.end(Buffer.from(body))
    })
  ).catch((error: unknown) => {
    response.statusCode = 500
    response.end(errorMessage(error))
  })

const stopServer = (server: Server): Promise<void> =>
  Effect.runPromise(
    Effect.callback<void, Error>((resume) => {
      const close = () => server.close((error) => resume(P.isUndefined(error) ? Effect.void : Effect.fail(error)))
      if (server.listening) close()
      else {
        server.once("listening", close)
        server.once("error", (error) => resume(Effect.fail(error)))
      }
    })
  )

const serve = (options: BunServeOptions): ReturnType<BunTestShim["serve"]> => {
  let handler = options.fetch
  let stopped: Promise<void> | undefined
  const hostname = options.hostname ?? "0.0.0.0"
  const port = options.unix === undefined ? listenPort(options.port) : undefined
  let bindError: Error | undefined
  let bindFailed = false
  const server = NodeHttp.createServer((request, response) => {
    collectRequestBody(request, response, options.maxRequestBodySize, (chunks) => {
      void respondToRequest(request, response, chunks, handle, handler)
    })
  })

  server.on("error", (error) => {
    bindError = error
    bindFailed = true
  })
  if (options.unix !== undefined) server.listen(options.unix)
  else server.listen(port, hostname)

  const handle: ReturnType<BunTestShim["serve"]> = {
    hostname,
    port,
    reload: (options) => {
      if (bindError !== undefined) {
        const error = bindError
        bindError = undefined
        throw error
      }
      handler = options.fetch
    },
    stop: () =>
      (bindFailed ? Promise.resolve() : (stopped ??= stopServer(server))).finally(() => {
        if (port !== undefined) releaseShimPort(port)
      })
  }
  return handle
}

const parseJsonlChunk: BunTestShim["JSONL"]["parseChunk"] = (content) => {
  const values: Array<unknown> = []
  let read = 0

  for (const line of Str.split("\n")(content)) {
    const lineWithTerminatorLength = line.length + (read + line.length < content.length ? 1 : 0)
    if (Str.trim(line).length === 0) {
      read += lineWithTerminatorLength
      continue
    }
    try {
      values.push(Result.getOrThrowWith(S.decodeResult(UnknownJson)(line), identity))
      read += lineWithTerminatorLength
    } catch (cause) {
      return {
        done: true,
        error: {
          message: `Failed to parse JSONL (${errorMessage(cause)})`
        },
        read,
        values
      }
    }
  }

  return {
    done: true,
    error: null,
    read,
    values
  }
}

const normalizeFilePath = (value: string): string => Str.replaceAll("\\", "/")(value)
const globMetaPattern = /[*?[{(!]/u

const scanRootForGlobPattern = (pattern: string): string => {
  const segments = Str.split("/")(normalizeFilePath(pattern))
  const staticSegments = O.match(
    A.findFirstIndex(segments, (segment) => globMetaPattern.test(segment)),
    {
      onNone: () => segments.slice(0, -1),
      onSome: (firstMetaSegment) => segments.slice(0, firstMetaSegment)
    }
  )
  return A.join(staticSegments, "/")
}

const isMissingPathError = (cause: unknown): boolean =>
  P.isError(cause) && P.hasProperty(cause, "code") && cause.code === "ENOENT"

class CryptoHasherShim {
  private readonly hasher: ReturnType<typeof NodeCrypto.createHash> | ReturnType<typeof NodeCrypto.createHmac>

  constructor(algorithm: string, hmacKey?: string | Uint8Array) {
    this.hasher = P.isUndefined(hmacKey) ? NodeCrypto.createHash(algorithm) : NodeCrypto.createHmac(algorithm, hmacKey)
  }

  update(data: string | Uint8Array): this {
    this.hasher.update(data)
    return this
  }

  digest(): Buffer
  digest(encoding: "base64" | "base64url" | "hex"): string
  digest(encoding?: "base64" | "base64url" | "hex"): Buffer | string {
    return P.isUndefined(encoding) ? this.hasher.digest() : this.hasher.digest(encoding)
  }
}

const cleanGlobPath = (value: string) => Str.replace(/^\.\//u, "")(normalizeFilePath(value))

class GlobShim {
  private readonly matcher: Glob.Glob
  private readonly negated: boolean
  private readonly descendants: Glob.Glob | undefined

  readonly pattern: string
  constructor(pattern: string) {
    this.pattern = pattern
    this.negated = Str.startsWith("!")(pattern)
    const source = cleanGlobPath(this.negated ? Str.slice(1)(pattern) : pattern)
    this.matcher = Glob.make(source, { dot: true })
    this.descendants = Str.endsWith("/**")(source) ? Glob.make(`${source}/*`, { dot: true }) : undefined
  }

  match(relativePath: string): boolean {
    const path = cleanGlobPath(relativePath)
    const matcher = this.descendants !== undefined && !Str.endsWith("/")(path) ? this.descendants : this.matcher
    return Glob.match(matcher, path) !== this.negated
  }

  scanSync(options?: BunGlobScanOptions): Iterable<string> {
    const cwd = options?.cwd ?? process.cwd()
    const entries: Array<string> = []
    const normalizedPattern = normalizeFilePath(this.pattern)
    const patternDepth = Str.split("/")(normalizedPattern).length
    const recursivePattern = Str.includes("**")(normalizedPattern)
    const scanRoot = scanRootForGlobPattern(normalizedPattern)
    const includeDirectories = options?.onlyFiles === false
    const outputPath = (relativePath: string, absolutePath: string): string =>
      options?.absolute === true ? normalizeFilePath(absolutePath) : relativePath

    const readDirectory = (directory: string) => {
      try {
        return NodeFS.readdirSync(directory, { withFileTypes: true })
      } catch (cause) {
        if (isMissingPathError(cause)) return []
        throw cause
      }
    }

    type Dirent = ReturnType<typeof readDirectory>[number]
    const visible = (entry: Dirent) => options?.dot === true || !Str.startsWith(".")(entry.name)
    const matches = (entry: Dirent, relativePath: string) =>
      (includeDirectories || entry.isFile()) && this.match(relativePath)
    const descend = (relativePath: string) => recursivePattern || Str.split("/")(relativePath).length < patternDepth

    const visit = (absoluteDirectory: string, relativeDirectory: string): void => {
      for (const dirent of A.filter(readDirectory(absoluteDirectory), visible)) {
        const relativePath = normalizeFilePath(NodePath.join(relativeDirectory, dirent.name))
        const absolutePath = NodePath.join(absoluteDirectory, dirent.name)

        if (matches(dirent, relativePath)) {
          entries.push(outputPath(relativePath, absolutePath))
        }
        if (dirent.isDirectory() && descend(relativePath)) visit(absolutePath, relativePath)
      }
    }

    if (scanRoot.length > 0 && includeDirectories && this.match(scanRoot)) {
      entries.push(outputPath(scanRoot, NodePath.join(cwd, scanRoot)))
    }
    visit(NodePath.join(cwd, scanRoot), scanRoot)
    return entries.sort()
  }
}

const renderMarkdownHtml = (content: string, options?: BunMarkdownOptions): string => {
  if (options?.tagFilter === false && /^<script\b/iu.test(Str.trimStart(content))) {
    return `${content}\n`
  }

  return `${micromark(content, {
    allowDangerousHtml: true,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()]
  })}\n`
}

if (!isBunTestShim(Reflect.get(globalThis, "Bun"))) {
  Reflect.set(globalThis, "Bun", {
    CryptoHasher: CryptoHasherShim,
    Glob: GlobShim,
    JSONL: {
      parseChunk: parseJsonlChunk
    },
    env: process.env,
    file,
    markdown: {
      html: renderMarkdownHtml
    },
    serve,
    shimPortLockDirectory,
    sleep: (milliseconds: number) => Effect.runPromise(Effect.sleep(milliseconds)),
    spawn,
    spawnSync,
    stderr: process.stderr,
    stdout: process.stdout,
    write
  } satisfies BunTestShim)
}

if (!hasFunctionProperty(globalThis.crypto, "timingSafeEqual")) {
  Reflect.set(globalThis.crypto, "timingSafeEqual", NodeCrypto.timingSafeEqual)
}

// Effect's Bun HTTP adapter consumes Bun's batched reader API. Node readers
// expose read() only; one returned chunk is a valid readMany() batch. Keep
// cancellation and locking on the original reader, and leave native Bun alone.
if (!hasFunctionProperty(ReadableStreamDefaultReader.prototype, "readMany")) {
  Object.defineProperty(ReadableStreamDefaultReader.prototype, "readMany", {
    configurable: true,
    writable: true,
    value: function <T>(this: ReadableStreamDefaultReader<T>) {
      return this.read().then((result) =>
        result.done ? { done: true, value: undefined } : { done: false, value: [result.value] }
      )
    }
  })
}
