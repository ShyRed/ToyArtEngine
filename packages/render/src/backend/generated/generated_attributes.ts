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
/** Per-instance sway phase attribute: float in [0, 1) (the rank). */
export const INSTANCE_PHASE_ATTRIBUTE = "instancePhase";
/** Per-instance pivot in the owner's space: vec3 (distance fade). */
export const INSTANCE_ORIGIN_ATTRIBUTE = "instanceOrigin";
