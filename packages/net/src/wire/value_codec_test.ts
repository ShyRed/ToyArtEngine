import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MessagePackWriter } from "./msgpack_writer.ts";
import { CLIENT_DECODE_LIMITS } from "./wire_limits.ts";
import { decodeValue, encodeValue } from "./value_codec.ts";
import { decodeBase64, encodeBase64 } from "./base64.ts";

function roundTrip(value: unknown): unknown {
  const writer = new MessagePackWriter();
  encodeValue(value, writer);
  return decodeValue(writer.view(), CLIENT_DECODE_LIMITS);
}

Deno.test("plain JSON-like data round-trips", () => {
  const value = {
    label: "toy-ä✓",
    hue: 210,
    scale: 1.25,
    big: 5000000000,
    negative: -40000,
    on: true,
    none: null,
    list: [1, "two", [3], { four: 4 }],
    raw: new Uint8Array([1, 2, 3]),
  };
  assertEquals(roundTrip(value), value);
});

Deno.test("objects become maps in insertion order; integers use the smallest form", () => {
  const writer = new MessagePackWriter();
  encodeValue({ b: 1, a: 2.5 }, writer);
  assertEquals(
    Array.from(writer.view(), (b) => b.toString(16).padStart(2, "0")).join(" "),
    "82 a1 62 01 a1 61 cb 40 04 00 00 00 00 00 00",
  );
});

Deno.test("undefined, functions, class instances and bigints are refused with the path", () => {
  const cases: [unknown, string][] = [
    [{ a: { b: undefined } }, "a.b"],
    [[1, () => 0], "[1]"],
    [{ when: new Date(0) }, "when"],
    [{ n: 1n }, "n"],
  ];
  for (const [value, path] of cases) {
    const error = assertThrows(() => encodeValue(value, new MessagePackWriter()));
    if (!isToyArtError(error, "TAE8107")) throw error;
    assertEquals((error.details as { path: string }).path, path);
  }
});

Deno.test("a cycle is refused instead of overflowing the stack", () => {
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const error = assertThrows(() => encodeValue(cyclic, new MessagePackWriter()));
  assertEquals(isToyArtError(error, "TAE8107"), true);
});

Deno.test("decodeValue refuses non-string keys, trailing bytes and deep nesting", () => {
  for (const bytes of [[0x81, 0x01, 0x02], [0x01, 0x02], [0x91, 0x91, 0x91, 0x01]]) {
    const error = assertThrows(() =>
      decodeValue(new Uint8Array(bytes), { maxBytes: 100, maxDepth: 2 })
    );
    assertEquals(isToyArtError(error, "TAE8107"), true);
  }
});

Deno.test("a __proto__ key stays an own data property", () => {
  const writer = new MessagePackWriter();
  writer.writeMapHeader(1);
  writer.writeString("__proto__");
  writer.writeInt(1);
  const value = decodeValue(writer.view(), CLIENT_DECODE_LIMITS) as Record<string, unknown>;
  assertEquals(Object.getPrototypeOf(value), Object.prototype);
  assertEquals(Object.keys(value), ["__proto__"]);
});

Deno.test("base64 matches the standard alphabet with padding", () => {
  for (const length of [0, 1, 2, 3, 4, 5, 300]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 11) & 0xff);
    const text = encodeBase64(bytes);
    assertEquals(text, btoa(String.fromCharCode(...bytes)));
    assertEquals(decodeBase64(text), bytes);
  }
  assertEquals(decodeBase64("abc"), null);
  assertEquals(decodeBase64("ab=c"), null);
  assertEquals(decodeBase64("@@@@"), null);
});
