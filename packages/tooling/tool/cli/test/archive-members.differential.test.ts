import * as NodeBuffer from "node:buffer";
import * as NodeZlib from "node:zlib";
import { readTarMembers } from "@beep/repo-cli/test/SharedInternals";
import { extractArchiveTextEntries } from "@beep/repo-cli/test/SyncDataToTs";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Bytes from "effect/Bytes";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { Header, Parser } from "tar";
import type { HeaderData } from "tar";

interface Member {
  readonly body?: string;
  readonly fields: HeaderData;
}

const block = (length: number) => Math.ceil(length / 512) * 512;

const paxRecords = (records: Record<string, string>): NodeBuffer.Buffer =>
  NodeBuffer.Buffer.from(
    A.join(
      A.map(R.toEntries(records), ([key, value]) => {
        const line = ` ${key}=${value}\n`;
        let length = line.length + 1;
        while (`${length}${line}`.length !== length) length += 1;
        return `${length}${line}`;
      }),
      ""
    )
  );

const tarOf = (members: ReadonlyArray<Member>): Uint8Array => {
  const parts: Array<NodeBuffer.Buffer> = [];
  for (const { fields, body } of members) {
    const content = NodeBuffer.Buffer.from(body ?? "");
    const header = NodeBuffer.Buffer.alloc(512);
    new Header({
      mode: 0o644,
      size: content.length,
      mtime: DateTime.toDateUtc(DateTime.makeUnsafe(0)),
      ...fields,
    }).encode(header);
    parts.push(
      header,
      NodeBuffer.Buffer.concat([content, NodeBuffer.Buffer.alloc(block(content.length) - content.length)])
    );
  }
  return NodeBuffer.Buffer.concat([...parts, NodeBuffer.Buffer.alloc(1024)]);
};

const longPath = `package/${Str.repeat(30)("deep/")}bin/turbo`;
const pax = paxRecords({ path: longPath });

const archives: ReadonlyArray<readonly [string, Uint8Array]> = [
  [
    "an npm package",
    tarOf([
      { fields: { path: "package/", type: "Directory", size: 0 } },
      { fields: { path: "package/package.json", type: "File" }, body: '{"name":"turbo"}' },
      { fields: { path: "package/bin/turbo", type: "File", mode: 0o755 }, body: Str.repeat(700)("x") },
    ]),
  ],
  [
    "a pax long path",
    NodeBuffer.Buffer.concat([
      tarOf([
        { fields: { path: "PaxHeader/turbo", type: "ExtendedHeader", size: pax.length }, body: pax.toString() },
      ]).subarray(0, 512 + block(pax.length)),
      tarOf([{ fields: { path: "package/bin/turbo", type: "File" }, body: "binary" }]),
    ]),
  ],
  [
    "links, an empty file and an old-style file",
    tarOf([
      { fields: { path: "package/empty", type: "File" }, body: "" },
      { fields: { path: "package/link", type: "SymbolicLink", linkpath: "empty", size: 0 } },
      { fields: { path: "package/hard", type: "Link", linkpath: "package/empty", size: 0 } },
      { fields: { path: "package/contiguous", type: "ContiguousFile" }, body: "seven" },
    ]),
  ],
];

const membersWithTarParser = (archive: Uint8Array) => {
  const members: Array<{ name: string; file: boolean; size: number; data: string }> = [];
  const parser = new Parser({
    strict: true,
    onReadEntry: (entry) => {
      const member = {
        name: entry.type === "Directory" ? Str.replace(/\/+$/u, "")(entry.path) : entry.path,
        file: entry.type === "File" || entry.type === "OldFile" || entry.type === "ContiguousFile",
        size: entry.size,
        data: "",
      };
      entry.on("data", (chunk: NodeBuffer.Buffer) => {
        member.data += chunk.toString("latin1");
      });
      members.push(member);
    },
  });
  parser.end(NodeBuffer.Buffer.from(archive));
  return members;
};

const latin1 = (chunks: ReadonlyArray<Uint8Array>) => NodeBuffer.Buffer.from(Bytes.concat(chunks)).toString("latin1");

const textEntriesWithTarParser = (bytes: Uint8Array, pathSuffixes: ReadonlyArray<string>) =>
  Effect.callback<Record<string, string>, string>((resume) => {
    const entries: Record<string, string> = {};
    const parser = new Parser({ strict: true });
    parser.on("entry", (entry) => {
      const suffix = A.findFirst(pathSuffixes, (s) => entry.path === s || Str.endsWith(`/${s}`)(entry.path));
      if (suffix._tag === "None") {
        entry.resume();
        return;
      }
      const chunks: Array<NodeBuffer.Buffer> = [];
      entry.on("data", (chunk: NodeBuffer.Buffer) => chunks.push(chunk));
      entry.on("end", () => {
        entries[suffix.value] = NodeBuffer.Buffer.concat(chunks).toString("utf8");
      });
    });
    parser.on("error", (cause) => resume(Effect.fail(String(cause))));
    parser.on("end", () => resume(Effect.succeed(entries)));
    parser.end(NodeBuffer.Buffer.from(bytes));
  });

describe("tar readers differential against the tar package", () => {
  it.effect.each(archives)(
    "lists the members of %s as tar's Parser does",
    Effect.fnUntraced(function* ([, archive]) {
      const members = yield* readTarMembers(archive);
      expect(A.map(members, ({ name, file, size, data }) => ({ name, file, size, data: latin1(data) }))).toStrictEqual(
        membersWithTarParser(archive)
      );
    })
  );

  it.effect.each(archives)(
    "extracts the text entries of gzipped %s as tar's Parser does",
    Effect.fnUntraced(function* ([, archive]) {
      const gzipped = NodeZlib.gzipSync(archive);
      const suffixes = ["package.json", "bin/turbo", "empty"];
      const expected = yield* Effect.result(textEntriesWithTarParser(gzipped, suffixes));
      const present = Result.isSuccess(expected) ? A.filter(suffixes, (suffix) => suffix in expected.success) : [];
      const actual = yield* extractArchiveTextEntries({ targetId: "fixture", bytes: gzipped, pathSuffixes: present });
      expect(actual).toStrictEqual(Result.getOrThrow(expected));
    })
  );
});
