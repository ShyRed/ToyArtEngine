/**
 * Generation Cache keys (M21 contract §11.3): the `sha-256` hex of a canonical JSON of the key
 * parts plus the engine's major.minor version, so an engine update that may change generated
 * pixels or meshes never reads an older entry. Since M23 (§9.1) the key also carries the Mesh
 * Detail version: a change of Mesh Detail values changes every key, even within one engine
 * version.
 *
 * @module
 */

import { MESH_DETAIL_VERSION } from "../mesh/mesh_detail_version.ts";

/** `"major.minor"` of a semver string (`"0.1.0"` → `"0.1"`; anything else is kept as is). */
export function engineMajorMinor(version: string): string {
  const match = /^(\d+)\.(\d+)/.exec(version);
  return match === null ? version : `${match[1]}.${match[2]}`;
}

/**
 * The stored key of `key` in `namespace`: sha-256 hex of `["toyart-generation", namespace, key,
 * major.minor, "meshDetail@<MESH_DETAIL_VERSION>"]` as JSON. Pure (async only because Web Crypto
 * is).
 */
export async function generationCacheKey(
  namespace: string,
  key: string,
  engineVersion: string,
): Promise<string> {
  const canonical = JSON.stringify([
    "toyart-generation",
    namespace,
    key,
    engineMajorMinor(engineVersion),
    `meshDetail@${MESH_DETAIL_VERSION}`,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  let hex = "";
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
