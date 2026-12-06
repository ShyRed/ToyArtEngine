/**
 * Render Components (three-free, registered in headless Games too). One file per Component under
 * `components/`; this path is kept so existing imports keep working.
 *
 * - M01/M02: `mesh`, `camera`, `light`.
 * - M03 (visual Components, §2.1): `readability`, `paperCutout`, `parallaxLayer`,
 *   `particleEmitter`, `feltTufts`.
 * - M04: `model` (an imported glTF mesh Asset, visual).
 * - M13: `water` (a stylized toon water surface, visual; `water/water_component.ts`).
 * - M20: `groupCamera`, `groupCameraTarget` (the Group Camera, `components/group_camera.ts`).
 *
 * @module
 */

export { Mesh } from "./components/mesh.ts";
export { Camera } from "./components/camera.ts";
export { Light } from "./components/light.ts";
export type { ReadabilityRole } from "./components/readability.ts";
export { Readability, READABILITY_ROLES } from "./components/readability.ts";
export { PaperCutout } from "./components/paper_cutout.ts";
export { ParallaxLayer } from "./components/parallax_layer.ts";
export { ParticleEmitter } from "./components/particle_emitter.ts";
export { FeltTufts } from "./components/felt_tufts.ts";
export { Model } from "./components/model.ts";
export { Water } from "./water/water_component.ts";
export { GroupCamera, GroupCameraTarget } from "./components/group_camera.ts";
