import { assertEquals, assertNotEquals } from "@std/assert";
import { hashSamples } from "./sfx_hash.ts";

/** Reference FNV-1a over the little-endian bytes, written independently of the implementation. */
function reference(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 4);
  const view = new DataView(bytes.buffer);
  samples.forEach((s, i) => view.setFloat32(i * 4, s, true));
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

Deno.test("hashSamples is FNV-1a over the Float32 bit patterns", () => {
  assertEquals(hashSamples(new Float32Array(0)), "811c9dc5");
  const samples = new Float32Array([0, 0.5, -0.25, 1e-7, -0]);
  assertEquals(hashSamples(samples), reference(samples));
});

Deno.test("hashSamples tells -0 from 0 and respects a subarray's offset", () => {
  assertNotEquals(hashSamples(new Float32Array([0])), hashSamples(new Float32Array([-0])));
  const whole = new Float32Array([9, 0.5, -0.25]);
  assertEquals(hashSamples(whole.subarray(1)), hashSamples(new Float32Array([0.5, -0.25])));
});
