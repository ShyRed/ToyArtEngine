import { assertEquals } from "@std/assert";
import vectors from "./random_vectors.v1.json" with { type: "json" };
import { fmix32, murmur3 } from "./murmur3.ts";

Deno.test("murmur3 matches the published MurmurHash3_x86_32 vectors", () => {
  const encoder = new TextEncoder();
  for (const { utf8, seed, hash } of vectors.murmur3) {
    assertEquals(murmur3(encoder.encode(utf8), seed), Number(hash), `"${utf8}" seed ${seed}`);
  }
});

Deno.test("murmur3 hashes every tail length (0 to 3 trailing bytes)", () => {
  // The vectors cover tails 0 ("test"), 1 ("Hello, world!") and 3 (the fox); each prefix of a
  // longer input must also hash without throwing and stay a uint32.
  const bytes = new TextEncoder().encode("abcdefg");
  for (let length = 0; length <= bytes.length; length++) {
    const hash = murmur3(bytes.subarray(0, length), 7);
    assertEquals(hash >>> 0, hash);
  }
});

Deno.test("fmix32 is a uint32 bijection fixing 0", () => {
  assertEquals(fmix32(0), 0);
  const seen = new Set<number>();
  for (let i = 0; i < 1000; i++) {
    const mixed = fmix32(i * 0x9e3779b9);
    assertEquals(mixed >>> 0, mixed);
    seen.add(mixed);
  }
  assertEquals(seen.size, 1000);
});
