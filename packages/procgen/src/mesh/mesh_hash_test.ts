import { assert, assertEquals, assertMatch, assertNotEquals } from "@std/assert";
import { generatedMeshBytes, hashBytes, hashGeneratedMesh } from "./mesh_hash.ts";
import { generatedMesh } from "./mesh_ops.ts";
import { blob } from "./primitives/blob.ts";
import { quadMesh } from "./mesh_test_helpers.ts";

Deno.test("hashGeneratedMesh is 16 hex digits and stable for equal meshes", () => {
  const a = generatedMesh([
    blob({ slot: "cream", family: "clay", radius: 1, noise: 0.1, seed: 3 }),
  ]);
  const b = generatedMesh([
    blob({ slot: "cream", family: "clay", radius: 1, noise: 0.1, seed: 3 }),
  ]);
  assertMatch(hashGeneratedMesh(a), /^[0-9a-f]{16}$/);
  assertEquals(hashGeneratedMesh(a), hashGeneratedMesh(b));
  assert(generatedMeshBytes(a).length > 4096, "spans several 4 KiB blocks");
});

Deno.test("every field changes the hash", () => {
  const base = generatedMesh([quadMesh()]);
  const hash = hashGeneratedMesh(base);
  const part = base.parts[0];
  const variants = [
    { ...base, parts: [{ ...part, family: "wood" }] },
    { ...base, parts: [{ ...part, slots: ["mint"] }] },
    { ...base, parts: [{ ...part, sway: new Float32Array([0, 0, 0, 1]) }] },
    { ...base, parts: [{ ...part, shade: new Float32Array([1, 1, 1, 0.9]) }] },
    { ...base, parts: [{ ...part, detail: part.detail.map((v, i) => i === 1 ? 0.5 : v) }] },
    { ...base, parts: [{ ...part, bake: { recipe: "grain" as const, seed: 1 } }] },
    {
      ...base,
      sockets: [{ name: "top", position: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 1, z: 0 } }],
    },
  ];
  for (const variant of variants) assertNotEquals(hashGeneratedMesh(variant), hash);
});

Deno.test("hashBytes hashes empty input and differs per block content", () => {
  assertMatch(hashBytes(new Uint8Array(0)), /^[0-9a-f]{16}$/);
  const a = new Uint8Array(9000);
  const b = a.slice();
  b[8999] = 1;
  assertNotEquals(hashBytes(a), hashBytes(b));
});

Deno.test("the bake hashes by content, not by key order", () => {
  const base = generatedMesh([quadMesh()]);
  const part = base.parts[0];
  const a = {
    ...base,
    parts: [{ ...part, bake: { recipe: "grain" as const, seed: 1, tileM: 2 } }],
  };
  const b = {
    ...base,
    parts: [{ ...part, bake: { tileM: 2, seed: 1, recipe: "grain" as const } }],
  };
  assertEquals(hashGeneratedMesh(a), hashGeneratedMesh(b));
});
