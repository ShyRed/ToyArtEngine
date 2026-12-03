/**
 * The World Map's geometry (EDT-21, M13 contract §16.2): the square of Chunks around the ring
 * centre a canvas shows at a zoom, Chunk ↔ canvas point mapping, ring outlines, the teleport target
 * of a clicked Chunk and the colours of the Chunk states. Pure.
 *
 * Map orientation: +x to the right, +z down (a top view with the camera's default heading).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { CHUNK_SIZE_M, type ChunkKey, type ChunkState } from "@toyart/world";

/** Zoom: the Chunks shown on each side of the centre (±16 to ±64, §16.2). */
export const WORLD_MAP_ZOOM = { min: 16, max: 64, default: 16 } as const;

/** Height above the terrain a teleport lands at, m (§16.2). */
export const TELEPORT_CLEARANCE_M = 2;

/** Fill colours of the built Chunk states (legend order). */
export const CHUNK_STATE_COLORS: Readonly<Record<ChunkState, string>> = {
  unloaded: "#2A2F3A",
  lowDetail: "#4C6A92",
  render: "#4FA36B",
  simulate: "#E9C46A",
};

/** Colour of the stalled and failed marks. */
export const CHUNK_PROBLEM_COLOR = "#E5484D";

/** Outline colour of Chunks the server knows outside the client's rings. */
export const SERVER_CHUNK_COLOR = "#9AA4B2";

/** Outline colour of Chunks selected for an upgrade. */
export const SELECTED_CHUNK_COLOR = "#FFB020";

/** What the map shows: centre, zoom and the canvas size in CSS px. */
export interface WorldMapView {
  readonly center: ChunkKey;
  /** Chunks on each side of the centre. */
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
}

/** A square on the canvas, CSS px. */
export interface MapRect {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** `zoom` clamped to {@link WORLD_MAP_ZOOM} (whole Chunks). */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return WORLD_MAP_ZOOM.default;
  return Math.min(WORLD_MAP_ZOOM.max, Math.max(WORLD_MAP_ZOOM.min, Math.round(zoom)));
}

/** The next zoom out (`1`: twice as many Chunks) or in (`-1`), clamped. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  return clampZoom(direction > 0 ? zoom * 2 : zoom / 2);
}

/** Edge of one Chunk on the canvas, CSS px. */
export function cellSize(view: WorldMapView): number {
  return Math.min(view.width, view.height) / (view.zoom * 2 + 1);
}

/** The canvas square of Chunk `key`. */
export function chunkRect(view: WorldMapView, key: ChunkKey): MapRect {
  const size = cellSize(view);
  return {
    x: view.width / 2 + (key.x - view.center.x - 0.5) * size,
    y: view.height / 2 + (key.z - view.center.z - 0.5) * size,
    size,
  };
}

/** The Chunk under canvas point (x, y). */
export function chunkAtPoint(view: WorldMapView, x: number, y: number): ChunkKey {
  const size = cellSize(view);
  return {
    x: view.center.x + Math.floor((x - view.width / 2) / size + 0.5) + 0,
    z: view.center.z + Math.floor((y - view.height / 2) / size + 0.5) + 0,
  };
}

/** True when `key` lies on the map. */
export function onMap(view: WorldMapView, key: ChunkKey): boolean {
  return Math.abs(key.x - view.center.x) <= view.zoom &&
    Math.abs(key.z - view.center.z) <= view.zoom;
}

/** The outline of a Streaming Ring of `radius` Chunks (Chebyshev) around the centre. */
export function ringRect(view: WorldMapView, radius: number): MapRect {
  const size = cellSize(view);
  const corner = chunkRect(view, { x: view.center.x - radius, z: view.center.z - radius });
  return { x: corner.x, y: corner.y, size: size * (radius * 2 + 1) };
}

/** The canvas point of World Position (x, z) (the Player marker). */
export function worldPoint(
  view: WorldMapView,
  position: Readonly<{ x: number; z: number }>,
): { x: number; y: number } {
  const size = cellSize(view);
  const centerX = (view.center.x + 0.5) * CHUNK_SIZE_M;
  const centerZ = (view.center.z + 0.5) * CHUNK_SIZE_M;
  return {
    x: view.width / 2 + ((position.x - centerX) / CHUNK_SIZE_M) * size,
    y: view.height / 2 + ((position.z - centerZ) / CHUNK_SIZE_M) * size,
  };
}

/**
 * Where a click on Chunk `key` teleports to: the Chunk's centre at the terrain height plus
 * {@link TELEPORT_CLEARANCE_M} (at the clearance above 0 when the client has no terrain there).
 */
export function teleportTarget(
  key: ChunkKey,
  heightAt: (x: number, z: number) => number | null,
): Vec3 {
  const x = (key.x + 0.5) * CHUNK_SIZE_M;
  const z = (key.z + 0.5) * CHUNK_SIZE_M;
  return { x, y: (heightAt(x, z) ?? 0) + TELEPORT_CLEARANCE_M, z };
}

/** The text key of a Chunk Key ("x,z"), used for selections. */
export function chunkId(key: ChunkKey): string {
  return `${key.x},${key.z}`;
}
