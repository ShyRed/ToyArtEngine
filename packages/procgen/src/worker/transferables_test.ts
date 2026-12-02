import { assertEquals } from "@std/assert";
import { collectTransferables } from "./transferables.ts";

Deno.test("collectTransferables lists every distinct buffer under typed arrays once", () => {
  const shared = new ArrayBuffer(64);
  const a = new Float32Array(shared, 0, 4);
  const b = new Uint8Array(shared, 16, 8);
  const c = new Uint32Array(3);
  const value = {
    kind: "recipe",
    output: { meshes: [{ key: "k", mesh: { parts: [{ positions: a, slotIndices: b }] } }] },
    batches: [{ ranks: c, again: c }],
    data: new Map([["x", new DataView(new ArrayBuffer(4))]]),
    plain: [1, "two", null, { three: 3 }],
  };
  const buffers = collectTransferables(value);
  assertEquals(buffers.length, 3);
  assertEquals(buffers.includes(shared), true);
  assertEquals(buffers.includes(c.buffer as ArrayBuffer), true);
  assertEquals(collectTransferables(42), []);
});

Deno.test("collectTransferables survives cycles", () => {
  const node: Record<string, unknown> = { array: new Float64Array(2) };
  node.self = node;
  assertEquals(collectTransferables(node).length, 1);
});
