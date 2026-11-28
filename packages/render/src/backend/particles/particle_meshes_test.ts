/**
 * Particle meshes (REN-15, §9.3) without a GPU: every particle attribute views the ring's one
 * interleaved records buffer, so a mesh needs at most 5 of WebGPU's 8 vertex buffers on every
 * Quality Preset (the GPU check is `particle_pipelines_gpu_test.ts`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSpawnRecord } from "../../particles/particle_spawn.ts";
import { qualitySettings } from "../../quality.ts";
import { ParticleMeshes } from "./particle_meshes.ts";
import { PARTICLE_ATTRIBUTES, PARTICLE_RECORD_STRIDE } from "./particle_ring.ts";
import { recordingMaterials, scene, three } from "./renderable_test_kit.ts";

/** WebGPU's guaranteed `maxVertexBuffers`. */
const WEBGPU_MAX_VERTEX_BUFFERS = 8;
/** three binds instance matrices as a uniform buffer up to this size, else as a vertex buffer. */
const UNIFORM_BUFFER_LIMIT_BYTES = 65536;

// deno-lint-ignore no-explicit-any
type Any = any;

/** The distinct GPU buffers a draw of this mesh binds as vertex buffers (three's grouping). */
function vertexBuffers(mesh: Any, capacity: number): Set<unknown> {
  const buffers = new Set<unknown>();
  for (const attribute of Object.values(mesh.geometry.attributes) as Any[]) {
    buffers.add(attribute.isInterleavedBufferAttribute ? attribute.data : attribute);
  }
  const color = mesh.instanceColor as Any;
  if (color !== null) buffers.add(color.isInterleavedBufferAttribute ? color.data : color);
  if (capacity * 16 * 4 > UNIFORM_BUFFER_LIMIT_BYTES) buffers.add(mesh.instanceMatrix);
  return buffers;
}

Deno.test("every particle attribute views one records buffer; ≤ 8 vertex buffers per mesh", () => {
  for (const level of ["low", "medium", "high"] as const) {
    const capacity = qualitySettings(level).particleCapacity;
    const meshes = new ParticleMeshes(three, scene(), recordingMaterials(), capacity);
    try {
      assert(meshes.meshes.length > 0);
      for (const particles of meshes.meshes) {
        const mesh = particles.mesh as Any;
        const views = Object.values(PARTICLE_ATTRIBUTES).map(({ name }) =>
          mesh.geometry.getAttribute(name)
        );
        for (const view of views) {
          assertEquals(view.isInterleavedBufferAttribute, true, `${mesh.name}: interleaved`);
          assertEquals(view.data, particles.records, `${mesh.name}: one records buffer`);
        }
        assertEquals(particles.records.stride, PARTICLE_RECORD_STRIDE);
        assertEquals(mesh.instanceColor, mesh.geometry.getAttribute("particleColor"));
        const count = vertexBuffers(mesh, capacity).size;
        assert(count <= 5, `${level} ${mesh.name}: ${count} vertex buffers`);
        assert(count <= WEBGPU_MAX_VERTEX_BUFFERS);
      }
    } finally {
      meshes.dispose();
    }
  }
});

Deno.test("an upload covers only the written records, including the wrapped tail", () => {
  const meshes = new ParticleMeshes(three, scene(), recordingMaterials(), 8);
  try {
    const particles = meshes.meshFor("puff", "toon");
    const ring = particles.ring;
    const white = new Float32Array([1, 1, 1]);
    const record = { ...createSpawnRecord(), life: 1, sizeStart: 1, sizeEnd: 1 };
    for (let index = 0; index < 6; index++) ring.write(record, white);
    particles.upload();
    assertEquals(particles.mesh.count, 6);
    assertEquals(
      particles.records.updateRanges.map((range) => ({ ...range })),
      [{ start: 0, count: 6 * PARTICLE_RECORD_STRIDE }],
    );
    for (let index = 0; index < 4; index++) ring.write(record, white); // slots 6, 7, 0, 1
    particles.upload();
    assertEquals(particles.mesh.count, 8);
    assertEquals(particles.records.updateRanges.map((range) => ({ ...range })), [
      { start: 6 * PARTICLE_RECORD_STRIDE, count: 2 * PARTICLE_RECORD_STRIDE },
      { start: 0, count: 2 * PARTICLE_RECORD_STRIDE },
    ]);
    assertEquals(ring.dirtyCount, 0);
  } finally {
    meshes.dispose();
  }
});
