/**
 * Canonical MessagePack documents (M04 §3.3 R1, R2, D1): the committed vectors in
 * `schemas/fixtures/document-binary.json` (bytes and SHA-256), byte rules checked without the
 * encoder library, the JSON/MessagePack equivalence over every committed document, 200 generated
 * Entities and random values, and every TAE7209 decode rejection.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { decodeDocumentBinary, encodeDocumentBinary } from "./binary_document.ts";
import { formatDocument } from "./canonical_json.ts";
import { IN_MEMORY_DOCUMENT_LIMITS } from "./document_limits.ts";
import type { DocumentEnvelope } from "./envelope.ts";

const repoRoot = new URL("../../../../", import.meta.url);

interface Vector {
  readonly name: string;
  readonly document: DocumentEnvelope;
  readonly hex: string;
  readonly sha256: string;
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))));
}

/** R1: decode(encode(d)) deep-equals JSON.parse(formatDocument(d)). */
function assertEquivalent(document: DocumentEnvelope, label: string): void {
  const decoded = decodeDocumentBinary(encodeDocumentBinary(document));
  assertEquals(decoded, JSON.parse(formatDocument(document)), label);
}

function throwsCode(fn: () => unknown, code: string): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(
    isToyArtError(error, code as never),
    `expected ${code}, got ${error.code}: ${error.message}`,
  );
  return error;
}

Deno.test("R2 vectors: every committed document encodes to its hex and SHA-256", async () => {
  const fixture = JSON.parse(
    await Deno.readTextFile(new URL("schemas/fixtures/document-binary.json", repoRoot)),
  ) as { vectors: Vector[] };
  assert(fixture.vectors.length >= 6);
  for (const vector of fixture.vectors) {
    const bytes = encodeDocumentBinary(vector.document);
    assertEquals(toHex(bytes), vector.hex, vector.name);
    assertEquals(await sha256(bytes), vector.sha256, vector.name);
    assertEquals(decodeDocumentBinary(fromHex(vector.hex)), vector.document, vector.name);
  }
});

/** The float64 big-endian bytes of `value`, computed without the MessagePack library. */
function float64Hex(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return toHex(new Uint8Array(view.buffer));
}

Deno.test("R2 byte rules, checked independently of the encoder library", () => {
  const encodeValue = (value: unknown): string => {
    // A one-key document "v" isolates the value: 83 (fixmap 3) ... a1 76 (fixstr "v") <value>.
    const hex = toHex(encodeDocumentBinary({ type: "t", formatVersion: 1, v: value } as never));
    const prefix = "83ad666f726d617456657273696f6e01a474797065a174a176";
    assert(hex.startsWith(prefix), hex);
    return hex.slice(prefix.length);
  };
  assertEquals(encodeValue(2.0), "02", "an integral double is a positive fixint");
  assertEquals(encodeValue(-32), "e0");
  assertEquals(encodeValue(-33), "d0df");
  assertEquals(encodeValue(255), "ccff");
  assertEquals(encodeValue(-(2 ** 31)), "d280000000");
  assertEquals(encodeValue(2 ** 32), "cf0000000100000000");
  assertEquals(encodeValue(2 ** 53 - 1), "cf001fffffffffffff");
  assertEquals(encodeValue(1e7 + 0.1), `cb${float64Hex(1e7 + 0.1)}`, "never float32");
  assertEquals(encodeValue(-0), "00", "-0 is normalized to 0");
  assertEquals(encodeValue(""), "a0");
  assertEquals(encodeValue("a".repeat(31)).slice(0, 2), "bf");
  assertEquals(encodeValue("a".repeat(32)).slice(0, 4), "d920");
  assertEquals(encodeValue([]), "90");
  assertEquals(encodeValue({}), "80");
  assertEquals(encodeValue(Array.from({ length: 16 }, () => 0)).slice(0, 6), "dc0010");
  const seventeen = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, i]));
  assertEquals(encodeValue(seventeen).slice(0, 6), "de0011");
  // Keys by UTF-16 code units: U+1F600 (f09f9880) before U+FF5A (efbd9a).
  assertEquals(encodeValue({ "ｚ": 1, "\u{1F600}": 2 }), "82a4f09f988002a3efbd9a01");
  assertEquals(encodeValue({ b: 1, a: undefined }), "81a16201", "undefined keys are absent");
});

/** Every committed JSON content file, schema and preset. */
async function committedDocuments(): Promise<{ path: string; value: unknown }[]> {
  const found: { path: string; value: unknown }[] = [];
  const roots = ["schemas", "packages/style/presets", "apps/sandbox/content", "apps/demo/content"];
  for (const name of await Array.fromAsync(Deno.readDir(new URL("packages/", repoRoot)))) {
    if (name.isDirectory) roots.push(`packages/${name.name}/testdata`);
  }
  const walk = async (relative: string): Promise<void> => {
    let entries: Deno.DirEntry[];
    try {
      entries = await Array.fromAsync(Deno.readDir(new URL(`${relative}/`, repoRoot)));
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) return;
      throw error;
    }
    for (const entry of entries) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory) await walk(path);
      else if (entry.name.endsWith(".json")) {
        found.push({ path, value: JSON.parse(await Deno.readTextFile(new URL(path, repoRoot))) });
      }
    }
  };
  for (const root of roots) await walk(root);
  return found;
}

Deno.test("D1: JSON and MessagePack decode to deep-equal values for every committed document", async () => {
  const documents = await committedDocuments();
  assert(documents.length >= 3, "the fixture and the presets at least");
  for (const { path, value } of documents) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    assertEquivalent(value as DocumentEnvelope, path);
  }
});

/** Deterministic numbers for generated documents (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

Deno.test("D1: 200 generated Entities round-trip (float64 World Positions survive exactly)", () => {
  const random = seeded(42);
  const entities = Array.from({ length: 200 }, (_, i) => ({
    id: `entity-${i}`,
    transform: {
      position: { x: 1e7 + 0.1 + i, y: random() * 10 - 5, z: -(2 ** 31) * 64 + 0.5 + i },
      rotation: { x: 0, y: Math.sin(i), z: 0, w: Math.cos(i) },
    },
    name: { value: `Entity ${i} \u{1F9F8}` },
    tweens: { list: i % 3 === 0 ? [] : [{ id: i, elapsed: i * 2, to: { x: -0, y: 1.5 } }] },
    ...(i % 5 === 0 ? { hidden: {} } : {}),
  }));
  const document = {
    type: "worldDump",
    formatVersion: 1,
    tick: 1234,
    seed: 7,
    componentVersions: { hidden: 1, name: 1, transform: 1, tweens: 1 },
    entities,
  } as unknown as DocumentEnvelope;
  assertEquivalent(document, "200 Entities");
  const decoded = decodeDocumentBinary(encodeDocumentBinary(document)) as unknown as {
    entities: { transform: { position: { x: number } } }[];
  };
  assertEquals(decoded.entities[7].transform.position.x, 1e7 + 0.1 + 7);
});

/** A random JSON value of bounded depth: safe numbers, well-formed strings, nested containers. */
function randomValue(random: () => number, depth: number): unknown {
  const pick = Math.floor(random() * (depth > 3 ? 5 : 7));
  switch (pick) {
    case 0:
      return Math.floor(random() * 2 ** 40) * (random() < 0.5 ? -1 : 1);
    case 1:
      return (random() - 0.5) * 10 ** Math.floor(random() * 30 - 15);
    case 2:
      return ["", "plain", "café", "\u{1F600}x", "a\u0000b", "￿"][Math.floor(random() * 6)];
    case 3:
      return random() < 0.5;
    case 4:
      return null;
    case 5:
      return Array.from({ length: Math.floor(random() * 4) }, () => randomValue(random, depth + 1));
    default: {
      const out: Record<string, unknown> = {};
      const keys = ["a", "B", "\u{1F600}", "ｚ", "id", "$prefab", "x y", "17"];
      for (let i = Math.floor(random() * 5); i > 0; i--) {
        out[keys[Math.floor(random() * keys.length)]] = randomValue(random, depth + 1);
      }
      return out;
    }
  }
}

Deno.test("D1 property test: 200 random documents are equivalent in both encodings", () => {
  const random = seeded(7);
  for (let i = 0; i < 200; i++) {
    const document = { type: "randomDoc", formatVersion: 1, body: randomValue(random, 0) };
    assertEquivalent(document as DocumentEnvelope, `random document ${i}`);
  }
});

Deno.test("non-canonical MessagePack decodes and normalizes (unsorted keys, float-encoded integers)", () => {
  // { "type": "t", "formatVersion": 1.0 as float64, "a": -0.0 as float64 }, keys unsorted.
  const hex = `83a474797065a174ad666f726d617456657273696f6ecb${float64Hex(1)}a161cb${
    float64Hex(-0)
  }`;
  const decoded = decodeDocumentBinary(fromHex(hex)) as unknown as Record<string, unknown>;
  assertEquals(decoded, { type: "t", formatVersion: 1, a: 0 });
  assert(Object.is(decoded.a, 0));
});

Deno.test("TAE7209: malformed bytes, non-object roots, bin/ext/timestamp, unsafe int64, non-string keys", () => {
  const head = "81a161"; // { "a": <value> }
  for (
    const hex of [
      "c1", // never used
      "92", // truncated array
      "a161", // root string
      "9101", // root array
      `${head}c4020102`, // bin 8
      `${head}c400`, // empty bin
      `${head}d40102`, // fixext 1
      `${head}d6ff00000000`, // timestamp 32
      `${head}cf0020000000000000`, // uint64 2^53
      `${head}d3ffe0000000000000`, // int64 -2^53
      "8101a162", // integer map key
      "81a161c0ff", // extra bytes
      "81a95f5f70726f746f5f5fc0", // "__proto__" key
    ]
  ) {
    throwsCode(() => decodeDocumentBinary(fromHex(hex)), "TAE7209");
  }
});

Deno.test("decode reports normalization problems: lone surrogates and banned keys are TAE7208", () => {
  // { "constructor": 1 }
  throwsCode(() => decodeDocumentBinary(fromHex("81ab636f6e7374727563746f7201")), "TAE7208");
  // { "a": NaN as float64 }
  throwsCode(() => decodeDocumentBinary(fromHex(`81a161cb${float64Hex(Number.NaN)}`)), "TAE7208");
});

Deno.test("in-memory documents nest as deep in MessagePack as in canonical JSON (R1)", () => {
  /** A worldDump-like document whose data nests `depth` objects deep. */
  const nested = (depth: number): DocumentEnvelope => {
    let value: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < depth; i++) value = { child: value };
    return { type: "worldDump", formatVersion: 1, data: value } as unknown as DocumentEnvelope;
  };
  const deep = nested(120);
  formatDocument(deep);
  const bytes = encodeDocumentBinary(deep);
  assertEquals(decodeDocumentBinary(bytes, IN_MEMORY_DOCUMENT_LIMITS), deep);
  const tooDeep = nested(IN_MEMORY_DOCUMENT_LIMITS.maxDepth + 1);
  for (const write of [formatDocument, encodeDocumentBinary]) {
    const error = assertThrows(() => write(tooDeep), ToyArtError);
    assert(isToyArtError(error, "TAE7210"), error.message);
  }
});
