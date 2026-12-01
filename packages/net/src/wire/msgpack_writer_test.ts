import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MessagePackWriter, utf8Length } from "./msgpack_writer.ts";

function hex(write: (writer: MessagePackWriter) => void): string {
  const writer = new MessagePackWriter(16);
  write(writer);
  return Array.from(writer.view(), (b) => b.toString(16).padStart(2, "0")).join(" ");
}

Deno.test("writeInt uses the smallest form by value (MessagePack-CSharp rules)", () => {
  const cases: [number, string][] = [
    [0, "00"],
    [127, "7f"],
    [128, "cc 80"],
    [255, "cc ff"],
    [256, "cd 01 00"],
    [1234, "cd 04 d2"],
    [65535, "cd ff ff"],
    [65536, "ce 00 01 00 00"],
    [4294967295, "ce ff ff ff ff"],
    [4294967296, "cf 00 00 00 01 00 00 00 00"],
    [Number.MAX_SAFE_INTEGER, "cf 00 1f ff ff ff ff ff ff"],
    [-1, "ff"],
    [-32, "e0"],
    [-33, "d0 df"],
    [-128, "d0 80"],
    [-129, "d1 ff 7f"],
    [-32768, "d1 80 00"],
    [-32769, "d2 ff ff 7f ff"],
    [-2147483648, "d2 80 00 00 00"],
    [-2147483649, "d3 ff ff ff ff 7f ff ff ff"],
    [-Number.MAX_SAFE_INTEGER, "d3 ff e0 00 00 00 00 00 01"],
  ];
  for (const [value, expected] of cases) {
    assertEquals(hex((w) => w.writeInt(value)), expected, `${value}`);
  }
  assertEquals(hex((w) => w.writeInt(-0)), "00");
});

Deno.test("writeInt refuses non-integers and values beyond ±2^53−1 with TAE8107", () => {
  for (const value of [0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const error = assertThrows(() => new MessagePackWriter().writeInt(value));
    assertEquals(isToyArtError(error, "TAE8107"), true);
  }
});

Deno.test("floats by declared width, nil and booleans", () => {
  assertEquals(hex((w) => w.writeFloat32(0.5)), "ca 3f 00 00 00");
  assertEquals(hex((w) => w.writeFloat64(-2.25)), "cb c0 02 00 00 00 00 00 00");
  assertEquals(hex((w) => w.writeFloat64(2)), "cb 40 00 00 00 00 00 00 00");
  assertEquals(hex((w) => w.writeNil()), "c0");
  assertEquals(
    hex((w) => {
      w.writeBool(true);
      w.writeBool(false);
    }),
    "c3 c2",
  );
});

Deno.test("strings by UTF-8 length: fixstr, str8, str16, str32", () => {
  assertEquals(hex((w) => w.writeString("")), "a0");
  assertEquals(hex((w) => w.writeString("toy-ä✓")), "a9 74 6f 79 2d c3 a4 e2 9c 93");
  assertEquals(hex((w) => w.writeString("a".repeat(31))).slice(0, 2), "bf");
  assertEquals(hex((w) => w.writeString("a".repeat(32))).slice(0, 5), "d9 20");
  assertEquals(hex((w) => w.writeString("a".repeat(256))).slice(0, 8), "da 01 00");
  assertEquals(hex((w) => w.writeString("a".repeat(65536))).slice(0, 14), "db 00 01 00 00");
  // Surrogate pairs become 4 bytes; a lone surrogate becomes U+FFFD like TextEncoder.
  for (const text of ["😀", "a\ud800b", "\udc00", "z\ud83d"]) {
    const writer = new MessagePackWriter();
    writer.writeString(text);
    const expected = new TextEncoder().encode(text);
    assertEquals(writer.view().subarray(1), expected, JSON.stringify(text));
    assertEquals(utf8Length(text), expected.length);
  }
});

Deno.test("bytes as bin8, bin16, bin32", () => {
  assertEquals(hex((w) => w.writeBytes(new Uint8Array([1, 2]))), "c4 02 01 02");
  assertEquals(hex((w) => w.writeBytes(new Uint8Array(300))).slice(0, 8), "c5 01 2c");
  assertEquals(hex((w) => w.writeBytes(new Uint8Array(70000))).slice(0, 14), "c6 00 01 11 70");
});

Deno.test("array and map headers", () => {
  assertEquals(hex((w) => w.writeArrayHeader(15)), "9f");
  assertEquals(hex((w) => w.writeArrayHeader(16)), "dc 00 10");
  assertEquals(hex((w) => w.writeArrayHeader(65536)), "dd 00 01 00 00");
  assertEquals(hex((w) => w.writeMapHeader(1)), "81");
  assertEquals(hex((w) => w.writeMapHeader(16)), "de 00 10");
});

Deno.test("reset reuses the buffer; toBytes copies; the buffer grows", () => {
  const writer = new MessagePackWriter(16);
  writer.writeString("x".repeat(100));
  const copy = writer.toBytes();
  assertEquals(copy.length, 102);
  writer.reset();
  writer.writeInt(1);
  assertEquals(writer.view(), new Uint8Array([1]));
  assertEquals(copy[0], 0xd9);
});
