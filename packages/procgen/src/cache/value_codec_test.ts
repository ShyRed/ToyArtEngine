import { assert, assertEquals } from "@std/assert";
import { decodeCacheValue, encodeCacheValue } from "./value_codec.ts";

Deno.test("value codec: plain data and typed arrays round-trip", () => {
  const shared = new Float32Array([0, 1, 2, 3, 4, 5]);
  const value = {
    kind: "merge",
    parts: [{
      positions: shared.subarray(3), // a view with an offset into a larger buffer
      indices: new Uint32Array([0, 1, 2]),
      slotIndices: new Uint8Array([7]),
      wide: new Float64Array([Math.PI]),
      family: "felt",
      bake: null,
      gone: undefined,
    }],
    data: { count: 3, flags: [true, false], nested: { "__proto__": 1 } },
  };
  const bytes = encodeCacheValue(value);
  assert(bytes !== null);
  const decoded = decodeCacheValue(bytes) as typeof value;
  assertEquals(decoded, value);
  const part = decoded.parts[0];
  assert(part.positions instanceof Float32Array);
  assertEquals([...part.positions], [3, 4, 5]);
  assert("gone" in part, "an undefined property stays present");
  assertEquals(Object.getPrototypeOf(decoded.data.nested), Object.prototype);
  // Every array has its own buffer: transferring one detaches no other.
  assert(part.positions.buffer !== part.indices.buffer);
  assertEquals(part.positions.byteOffset, 0);
});

Deno.test("value codec: values it cannot represent are not encoded", () => {
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  for (
    const value of [
      { map: new Map() },
      { set: new Set() },
      { date: new Date(0) },
      { n: Number.NaN },
      { n: Infinity },
      { f: () => 0 },
      { view: new DataView(new ArrayBuffer(4)) },
      { "\u0000": 1 },
      cyclic,
    ]
  ) {
    assertEquals(encodeCacheValue(value), null, Deno.inspect(value));
  }
  // The same array twice is no cycle.
  const array = new Uint8Array([1]);
  assert(encodeCacheValue({ a: array, b: array, list: [[1], [1]] }) !== null);
});

Deno.test("value codec: bytes of another version or truncated bytes decode to null", () => {
  const bytes = encodeCacheValue({ data: new Float32Array(8) })!;
  assertEquals(decodeCacheValue(bytes.subarray(0, bytes.byteLength - 4)), null);
  const header = new TextEncoder().encode(JSON.stringify({ version: 999, value: 1 }));
  const other = new Uint8Array(4 + header.byteLength);
  new DataView(other.buffer).setUint32(0, header.byteLength, true);
  other.set(header, 4);
  assertEquals(decodeCacheValue(other), null);
  assertEquals(decodeCacheValue(new Uint8Array([1, 2])), null);
});
