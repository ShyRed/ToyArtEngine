/**
 * NET-10 quantization against the shared vectors `schemas/fixtures/net-quantization.json`, which
 * the C# `QuantizationTests` check too (M09 contract §6).
 */

import { assert, assertEquals } from "@std/assert";
import type { NetTransform, NetVector } from "../generated/protocol.g.ts";
import {
  dequantizePosition,
  dequantizeRotation,
  dequantizeVelocity,
  POSITION_UNIT_M,
  quantizePosition,
  quantizeRotation,
  quantizeVelocity,
  ROTATION_BITS,
} from "./quantize.ts";

interface Vectors {
  positions: {
    name: string;
    chunkSizeMeters: number;
    position: number[];
    quantized: Omit<NetTransform, "rotation">;
    dequantized: number[];
  }[];
  rotations: { name: string; rotation: number[]; packed: number; dequantized: number[] }[];
  velocities: { name: string; velocity: number[]; quantized: NetVector; dequantized: number[] }[];
}

const vectors = JSON.parse(
  await Deno.readTextFile(
    new URL("../../../../schemas/fixtures/net-quantization.json", import.meta.url),
  ),
) as Vectors;

function assertClose(actual: number[], expected: number[], name: string): void {
  actual.forEach((value, i) => {
    assert(Math.abs(value - expected[i]) <= 1e-9, `${name}[${i}]: ${value} vs ${expected[i]}`);
  });
}

Deno.test("constants", () => {
  assertEquals(POSITION_UNIT_M, 0.001);
  assertEquals(ROTATION_BITS, 10);
});

Deno.test("positions match the shared vectors", () => {
  for (const v of vectors.positions) {
    const [x, y, z] = v.position;
    const out = { chunkX: 9, chunkZ: 9, x: 9, y: 9, z: 9, rotation: 77 };
    const quantized = quantizePosition({ x, y, z }, v.chunkSizeMeters, out);
    assertEquals(quantized, out);
    assertEquals(
      { ...quantized, rotation: undefined },
      { ...v.quantized, rotation: undefined },
      v.name,
    );
    assertEquals(out.rotation, 77, "rotation is left alone");
    const back = dequantizePosition(quantized, v.chunkSizeMeters, { x: 0, y: 0, z: 0 });
    assertClose([back.x, back.y, back.z], v.dequantized, v.name);
  }
});

Deno.test("rotations match the shared vectors and stay unit length", () => {
  for (const v of vectors.rotations) {
    const [x, y, z, w] = v.rotation;
    const packed = quantizeRotation({ x, y, z, w });
    assertEquals(packed, v.packed, v.name);
    assert(packed >= 0 && packed <= 0xffffffff);
    const back = dequantizeRotation(packed, { x: 0, y: 0, z: 0, w: 1 });
    assertClose([back.x, back.y, back.z, back.w], v.dequantized, v.name);
    const length = Math.hypot(back.x, back.y, back.z, back.w);
    assert(Math.abs(length - 1) < 2e-3, `${v.name}: length ${length}`);
  }
});

Deno.test("a rotation survives quantization within the 10-bit precision", () => {
  const length = Math.hypot(0.2, 0.1, 0.9, -0.3);
  const q = { x: 0.2 / length, y: 0.1 / length, z: 0.9 / length, w: -0.3 / length };
  const back = dequantizeRotation(quantizeRotation(q), { x: 0, y: 0, z: 0, w: 1 });
  const dot = Math.abs(q.x * back.x + q.y * back.y + q.z * back.z + q.w * back.w);
  assert(dot > 0.99999, `dot ${dot}`);
});

Deno.test("velocities match the shared vectors", () => {
  for (const v of vectors.velocities) {
    const [x, y, z] = v.velocity;
    const quantized = quantizeVelocity({ x, y, z }, { x: 0, y: 0, z: 0 });
    assertEquals(quantized, v.quantized, v.name);
    const back = dequantizeVelocity(quantized, { x: 0, y: 0, z: 0 });
    assertClose([back.x, back.y, back.z], v.dequantized, v.name);
  }
});
