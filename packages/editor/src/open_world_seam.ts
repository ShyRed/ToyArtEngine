/**
 * The Open World seam of the editor (M13 §16.2, EDT-10, EDT-21): what the Terrain brush and the
 * World Map need from `game.openWorld`, implemented by the engine in `editor_host.ts`. The editor
 * never imports `@toyart/engine` or three (M08 rule), so the types are declared here; they match
 * the engine's `TerrainBrushInput` and `OpenWorldChunkInfo` structurally.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { ChunkKey, ChunkState, StreamingRingRadii } from "@toyart/world";

/** A terrain brush (`EditTerrain`), in metres; the same shape as the engine's `TerrainBrushInput`. */
export interface TerrainBrushInput {
  readonly mode: "raise" | "lower" | "smooth" | "flatten" | "paint";
  /** World Position of the brush centre (y ignored). */
  readonly center: Readonly<Vec3>;
  /** Radius, m (0.25..32). */
  readonly radius: number;
  /** raise/lower: height change at the centre, m; smooth/flatten: 0..1 of the way to the target. */
  readonly strength: number;
  /** flatten: absolute target height, m. */
  readonly target?: number;
  /** paint: material name. */
  readonly material?: string;
}

/** One Chunk on the World Map. */
export interface EditorChunkInfo {
  readonly key: ChunkKey;
  /** The built state. */
  readonly state: ChunkState;
  /** True while an owned Entity is held at its border. */
  readonly stalled: boolean;
  /** True when its data failed or was refused. */
  readonly failed: boolean;
  /** Ops in its Edit Layer. */
  readonly editOps: number;
}

/** The answer of {@link EditorOpenWorldSeam.editTerrain}. */
export interface TerrainEditResult {
  readonly ok: boolean;
  /** The Game error's code ("" when ok). */
  readonly code: string;
  /** The Game error's String Table key ("" when ok). */
  readonly key: string;
  /** The error's String Table text (the engine localizes it); absent when ok. */
  readonly text?: string;
}

/** What the editor needs of the Open World (`EditorHost.openWorld`). */
export interface EditorOpenWorldSeam {
  /** True in an Open World Room. */
  readonly active: boolean;
  /** The Game World id ("" when none). */
  readonly worldId: string;
  /** The ring centre Chunk. */
  center(): ChunkKey;
  /** Every known Chunk, written into out (cleared first) and returned. */
  chunks(out?: EditorChunkInfo[]): EditorChunkInfo[];
  /** Calls listener when Chunks change; returns the unsubscribe function. */
  onChange(listener: () => void): () => void;
  /** Moves the Player (World Position). */
  teleport(position: Readonly<Vec3>): void;
  /** Runs a brush; `code` and `key` are the Game error's on failure ("" when ok). */
  editTerrain(brush: TerrainBrushInput): Promise<TerrainEditResult>;
  /** Edited terrain height at a World Position, or null without terrain. */
  heightAt(x: number, z: number): number | null;
  /** The material names of the Chunk under a World Position (empty without terrain). */
  materialsAt(x: number, z: number): readonly string[];
  /** The Streaming Ring radii (World Map outlines); absent: the defaults. */
  readonly rings?: StreamingRingRadii;
  /** World Position of the Player (World Map marker), or null without one. */
  playerPosition?(): Readonly<Vec3> | null;
}
