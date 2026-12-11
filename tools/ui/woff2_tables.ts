/**
 * A minimal WOFF2 table reader (WOFF2 spec §4, §5): parses the header and the table directory,
 * Brotli-decompresses the table stream with `node:zlib` and returns each table's bytes. Tables
 * WOFF2 stores transformed (`glyf`, `loca`, sometimes `hmtx`) are returned as stored and flagged,
 * so a caller that needs one of them can refuse it; `head`, `hhea`, `OS/2` and `cmap` are never
 * transformed.
 *
 * @module
 */

import { brotliDecompressSync } from "node:zlib";

/** One table of a decompressed WOFF2 file. */
export interface Woff2Table {
  readonly bytes: Uint8Array;
  /** True when WOFF2 stored the table transformed (its bytes are not the sfnt table). */
  readonly transformed: boolean;
}

/** WOFF2's known-table tags, indexed by the 6-bit tag index of a directory entry (WOFF2 §5.1). */
// deno-fmt-ignore
const KNOWN_TAGS: readonly string[] = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca",
  "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea",
  "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL",
  "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar",
  "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat",
  "Gloc", "Feat", "Sill",
];

const WOFF2_SIGNATURE = 0x774f4632; // "wOF2"
const COLLECTION_FLAVOR = 0x74746366; // "ttcf"
const WOFF2_HEADER_BYTES = 48;

/** Reads a UIntBase128 (WOFF2 §4.1); returns the value and the next position. */
function readBase128(bytes: Uint8Array, start: number): { value: number; next: number } {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    const byte = bytes[start + i];
    if (byte === undefined) throw new Error("WOFF2: truncated UIntBase128");
    if (i === 0 && byte === 0x80) throw new Error("WOFF2: UIntBase128 with a leading zero");
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return { value, next: start + i + 1 };
  }
  throw new Error("WOFF2: UIntBase128 longer than 5 bytes");
}

/** True when a directory entry's table is stored transformed (WOFF2 §5.1, §5.3). */
function isTransformed(tag: string, transformVersion: number): boolean {
  if (tag === "glyf" || tag === "loca") return transformVersion !== 3;
  return transformVersion !== 0;
}

/** Decompresses a WOFF2 file and returns its tables by tag (single fonts, not collections). */
export function readWoff2Tables(file: Uint8Array): Map<string, Woff2Table> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.byteLength < WOFF2_HEADER_BYTES || view.getUint32(0) !== WOFF2_SIGNATURE) {
    throw new Error("not a WOFF2 file (no wOF2 signature)");
  }
  if (view.getUint32(4) === COLLECTION_FLAVOR) throw new Error("WOFF2 collections are not read");
  const numTables = view.getUint16(12);
  const totalCompressedSize = view.getUint32(20);

  const directory: { tag: string; length: number; transformed: boolean }[] = [];
  let position = WOFF2_HEADER_BYTES;
  for (let i = 0; i < numTables; i++) {
    const flags = file[position++];
    const tagIndex = flags & 0x3f;
    let tag: string;
    if (tagIndex === 63) {
      tag = String.fromCharCode(...file.subarray(position, position + 4));
      position += 4;
    } else {
      tag = KNOWN_TAGS[tagIndex];
    }
    const origLength = readBase128(file, position);
    position = origLength.next;
    const transformed = isTransformed(tag, flags >> 6);
    let length = origLength.value;
    if (transformed) {
      const transformLength = readBase128(file, position);
      position = transformLength.next;
      length = transformLength.value;
    }
    directory.push({ tag, length, transformed });
  }

  // The tables follow each other in directory order, without padding (WOFF2 §5.4).
  const stream = new Uint8Array(
    brotliDecompressSync(file.subarray(position, position + totalCompressedSize)),
  );
  const tables = new Map<string, Woff2Table>();
  let offset = 0;
  for (const { tag, length, transformed } of directory) {
    if (offset + length > stream.byteLength) {
      throw new Error("WOFF2: table stream shorter than its directory");
    }
    tables.set(tag, { bytes: stream.subarray(offset, offset + length), transformed });
    offset += length;
  }
  return tables;
}
