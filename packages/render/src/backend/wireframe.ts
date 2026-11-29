/**
 * The debug wireframe switch (DEV-20, M05 contract §15.2): `renderer.setWireframe(on)` sets
 * `wireframe` on every toy material and outline hull material (both backends) without a Quality
 * switch. three.js 0.187 keys render pipelines by material properties, so the change bumps the
 * material version (`needsUpdate`) and the backend opens a settle window for the rebuild.
 *
 * @module
 */

/** The members of a three.js material this switch writes. */
export interface WireframeMaterial {
  wireframe: boolean;
  needsUpdate: boolean;
}

/** Sets `wireframe` on one material; a no-op when it already has that value. */
export function setMaterialWireframe(material: WireframeMaterial, on: boolean): void {
  if (material.wireframe === on) return;
  material.wireframe = on;
  material.needsUpdate = true;
}
