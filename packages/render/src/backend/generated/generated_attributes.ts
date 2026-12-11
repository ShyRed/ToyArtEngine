/**
 * Vertex attribute names of generated content (M11 contract §11.3), apart from the TSL vertex stage
 * (`generated_vertex.ts`) so the toy material graphs name them without importing that stage.
 *
 * @module
 */

/** Per-vertex sway weight attribute (from `MeshData.sway`). */
export const GENERATED_SWAY_ATTRIBUTE = "sway";
/** Per-instance tint attribute: vec2 (dL, dHue degrees). */
export const INSTANCE_TINT_ATTRIBUTE = "instanceTint";
/** Per-instance pivot in the owner's space: vec3 (distance fade). */
export const INSTANCE_ORIGIN_ATTRIBUTE = "instanceOrigin";
/**
 * Per-instance state of a `generatedInstanced` draw (M23 §4.4): vec3 (x: the Owner Batch fade
 * 0 … 1, the card's share; y: hidden 0 or 1; z: the sway phase in [0, 1), the rank, M11's
 * `instancePhase`). Every `generatedInstanced` geometry carries it (fade and hidden 0 outside
 * Owner Batches), so the kind keeps one graph. The phase shares the attribute so an instanced
 * draw stays within the 8 vertex buffers that let instanced meshes share one build.
 */
export const OWNER_STATE_ATTRIBUTE = "ownerState";
/** Floats per instance of {@link OWNER_STATE_ATTRIBUTE}. */
export const OWNER_STATE_FLOATS = 3;
/** Offset of the sway phase in an instance's {@link OWNER_STATE_ATTRIBUTE} floats. */
export const OWNER_STATE_PHASE = 2;

/**
 * A new {@link OWNER_STATE_ATTRIBUTE} array for instances with these sway phases (fade and hidden
 * 0); at least one instance, as three.js needs a non-empty buffer.
 */
export function ownerStateArray(phases: ArrayLike<number>): Float32Array {
  const array = new Float32Array(Math.max(1, phases.length) * OWNER_STATE_FLOATS);
  for (let i = 0; i < phases.length; i++) {
    array[i * OWNER_STATE_FLOATS + OWNER_STATE_PHASE] = phases[i];
  }
  return array;
}
