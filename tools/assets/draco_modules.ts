/**
 * The Draco WASM modules (`draco3dgltf`, glTF build), created once per process and typed for
 * gltf-transform's `draco3d.decoder` / `draco3d.encoder` dependencies (M04 §11.2 step 4).
 *
 * @module
 */

import draco3d from "draco3dgltf";

/** The two factory functions the package exports (it ships no type declarations). */
interface Draco3dFactories {
  createDecoderModule(options?: Record<string, unknown>): Promise<unknown>;
  createEncoderModule(options?: Record<string, unknown>): Promise<unknown>;
}

const factories = draco3d as unknown as Draco3dFactories;
let decoder: Promise<unknown> | null = null;
let encoder: Promise<unknown> | null = null;

/** The Draco decoder module (gltf-transform dependency "draco3d.decoder"). */
export function dracoDecoderModule(): Promise<unknown> {
  decoder ??= factories.createDecoderModule();
  return decoder;
}

/** The Draco encoder module (gltf-transform dependency "draco3d.encoder"). */
export function dracoEncoderModule(): Promise<unknown> {
  encoder ??= factories.createEncoderModule();
  return encoder;
}
