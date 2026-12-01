import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MessagePackReader } from "./msgpack_reader.ts";
import { MessagePackWriter } from "./msgpack_writer.ts";
import { CLIENT_DECODE_LIMITS, resolveWireLimits, type WireLimits } from "./wire_limits.ts";

function reader(hex: string, limits: WireLimits = CLIENT_DECODE_LIMITS): MessagePackReader {
  return new MessagePackReader(
    Uint8Array.from(hex.split(" ").filter((p) => p !== ""), (p) => parseInt(p, 16)),
    limits,
  );
}

function assertInvalid(run: () => unknown, offset?: number): void {
  const error = assertThrows(run);
  if (!isToyArtError(error, "TAE8107")) throw error;
  if (offset !== undefined) assertEquals((error.details as { offset: number }).offset, offset);
}

Deno.test("readInt reads every integer form the writer produces", () => {
  const values = [
    0,
    127,
    128,
    255,
    256,
    65535,
    65536,
    4294967295,
    4294967296,
    Number.MAX_SAFE_INTEGER,
    -1,
    -32,
    -33,
    -128,
    -129,
    -32768,
    -32769,
    -2147483648,
    -2147483649,
    -Number.MAX_SAFE_INTEGER,
  ];
  const writer = new MessagePackWriter();
  for (const value of values) writer.writeInt(value);
  const r = new MessagePackReader(writer.view(), CLIENT_DECODE_LIMITS);
  for (const value of values) {
    assertEquals(r.peekType(), "int");
    assertEquals(r.readInt(), value);
  }
  assertEquals(r.isAtEnd(), true);
});

Deno.test("readInt refuses values beyond ±2^53−1 and non-integers", () => {
  assertInvalid(() => reader("cf 00 20 00 00 00 00 00 00").readInt(), 0);
  assertInvalid(() => reader("d3 ff c0 00 00 00 00 00 00").readInt(), 0);
  assertInvalid(() => reader("ca 3f 00 00 00").readInt(), 0);
});

Deno.test("readNumber reads floats and integers", () => {
  const r = reader("ca 3f 00 00 00 cb c0 02 00 00 00 00 00 00 05");
  assertEquals(r.peekType(), "float");
  assertEquals(r.readNumber(), 0.5);
  assertEquals(r.readNumber(), -2.25);
  assertEquals(r.readNumber(), 5);
});

Deno.test("strings, bytes, nil and booleans", () => {
  const writer = new MessagePackWriter();
  writer.writeString("toy-ä✓");
  writer.writeString("a".repeat(300));
  writer.writeBytes(new Uint8Array([9, 8]));
  writer.writeNil();
  writer.writeBool(true);
  const r = new MessagePackReader(writer.view(), CLIENT_DECODE_LIMITS);
  assertEquals(r.readString(), "toy-ä✓");
  assertEquals(r.peekType(), "string");
  assertEquals(r.readString(), "a".repeat(300));
  assertEquals(r.peekType(), "bytes");
  assertEquals(r.readBytes(), new Uint8Array([9, 8]));
  assertEquals(r.peekType(), "nil");
  r.readNil();
  assertEquals(r.readBool(), true);
  assertEquals(r.isAtEnd(), true);
});

Deno.test("readBytes returns a copy", () => {
  const source = new Uint8Array([0xc4, 0x01, 0x07]);
  const bytes = new MessagePackReader(source, CLIENT_DECODE_LIMITS).readBytes();
  source[2] = 0;
  assertEquals(bytes[0], 7);
});

Deno.test("type mismatches and truncation are TAE8107 with the offset", () => {
  assertInvalid(() => reader("05").readString(), 0);
  assertInvalid(() => reader("a3 61").readString(), 0);
  assertInvalid(() => reader("cd 01").readInt(), 0);
  assertInvalid(() => reader("").peekType(), 0);
  assertInvalid(() => reader("c7 01 00 00").peekType(), 0);
  const r = reader("01 a1");
  r.readInt();
  assertInvalid(() => r.readBool(), 1);
});

Deno.test("the byte limit is checked first", () => {
  assertInvalid(() => reader("01 02 03", { maxBytes: 2, maxDepth: 4 }), 0);
});

Deno.test("container headers count depth up to maxDepth; endContainer pops it", () => {
  const limits = { maxBytes: 100, maxDepth: 2 };
  const r = reader("92 91 01 91 02", limits);
  assertEquals(r.readArrayHeader(), 2);
  assertEquals(r.readArrayHeader(), 1);
  assertEquals(r.readInt(), 1);
  r.endContainer();
  assertEquals(r.readArrayHeader(), 1);
  assertEquals(r.readInt(), 2);
  r.endContainer();
  r.endContainer();
  assertInvalid(() => reader("91 91 91 01", limits).skip(), 2);
  assertInvalid(() => reader("81 a1 61 81 a1 62 81 a1 63 01", limits).skip());
});

Deno.test("a container longer than the remaining bytes is refused before reading", () => {
  assertInvalid(() => reader("dd 7f ff ff ff 01").readArrayHeader(), 5);
  assertInvalid(() => reader("df 00 00 10 00").readMapHeader());
});

Deno.test("skip skips any value, containers included", () => {
  const writer = new MessagePackWriter();
  writer.writeMapHeader(2);
  writer.writeString("a");
  writer.writeArrayHeader(3);
  writer.writeNil();
  writer.writeFloat64(1.5);
  writer.writeBytes(new Uint8Array(3));
  writer.writeString("b");
  writer.writeBool(false);
  writer.writeInt(42);
  const r = new MessagePackReader(writer.view(), CLIENT_DECODE_LIMITS);
  r.skip();
  assertEquals(r.readInt(), 42);
  assertEquals(r.isAtEnd(), true);
});

Deno.test("resolveWireLimits fills in the client defaults", () => {
  assertEquals(CLIENT_DECODE_LIMITS, { maxBytes: 4 * 1024 * 1024, maxDepth: 16 });
  assertEquals(resolveWireLimits({ maxDepth: 3 }), { maxBytes: 4 * 1024 * 1024, maxDepth: 3 });
});
