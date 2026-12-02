/**
 * Shared part geometries of generated meshes by mesh key, reference counted, with their color
 * progress (M11 contract §11.2, §11.7). A new entry's colors are written in apply slices
 * ({@link GeneratedMeshCache.advanceColors}) before anything draws it; a palette change resets the
 * progress of the entries whose slots moved, and the apply queue recolors them in slices. The first
 * coloring also accumulates each part's bounding sphere (`accumulatePartBounds`), so creating a
 * draw never walks a part's vertices.
 *
 * @module
 */

import type { GeneratedMesh } from "@toyart/procgen";
import type { StyleState } from "@toyart/style";
import type { ColorResolver } from "../color_resolver.ts";
import type { ThreeModule } from "../three_types.ts";
import {
  accumulatePartBounds,
  createGeneratedPartGeometry,
  type GeneratedPartGeometry,
  markColorsChanged,
} from "./generated_geometry.ts";
import { writeVertexColors } from "./palette_colors.ts";

/** The Palette Vector of the Frame (the style uniforms of the backend). */
export interface PaletteFrame {
  readonly style: StyleState;
  readonly framePalette: Readonly<Float64Array>;
}

/** One cached mesh. */
export interface MeshEntry {
  readonly key: string;
  readonly mesh: GeneratedMesh;
  readonly parts: readonly GeneratedPartGeometry[];
  /** Vertices colored per part with the current palette. */
  readonly colored: number[];
  users: number;
}

/** The shared generated geometries of one backend (see the module doc). */
export class GeneratedMeshCache {
  readonly #three: ThreeModule;
  readonly #colors: ColorResolver;
  readonly #palette: () => PaletteFrame;
  readonly #entries = new Map<string, MeshEntry>();

  constructor(three: ThreeModule, colors: ColorResolver, palette: () => PaletteFrame) {
    this.#three = three;
    this.#colors = colors;
    this.#palette = palette;
  }

  /** Entries held. */
  get size(): number {
    return this.#entries.size;
  }

  /**
   * The entry of `key` (created from `mesh` when new); `release` it when done. Equal keys must
   * mean the same mesh: a live entry of `key` holding another mesh object throws, since sharing it
   * would draw stale geometry (callers put a content revision into owner-scoped keys).
   */
  acquire(key: string, mesh: GeneratedMesh): MeshEntry {
    let entry = this.#entries.get(key);
    if (entry !== undefined && entry.mesh !== mesh) {
      throw new Error(
        `Generated mesh key "${key}" is in use by another mesh; a mesh key must identify its content.`,
      );
    }
    if (entry === undefined) {
      const { style, framePalette } = this.#palette();
      const parts = mesh.parts.map((part) => {
        const geometry = createGeneratedPartGeometry(this.#three, part, this.#colors);
        geometry.palette.refresh(style, framePalette);
        return geometry;
      });
      entry = { key, mesh, parts, colored: parts.map(() => 0), users: 0 };
      this.#entries.set(key, entry);
    }
    entry.users++;
    return entry;
  }

  /** Gives an entry back; the last user disposes nothing GPU-side (draw geometries own uploads). */
  release(entry: MeshEntry): void {
    entry.users--;
    if (entry.users <= 0) this.#entries.delete(entry.key);
  }

  /** True once every part is colored with the current palette (and has its bounding sphere). */
  isColored(entry: MeshEntry): boolean {
    for (let part = 0; part < entry.parts.length; part++) {
      if (entry.colored[part] < entry.parts[part].vertexCount) return false;
    }
    return true;
  }

  /** Colors up to `maxVertices` more vertices of an entry; returns the vertices written. */
  advanceColors(entry: MeshEntry, maxVertices: number): number {
    let written = 0;
    for (let index = 0; index < entry.parts.length && written < maxVertices; index++) {
      const part = entry.parts[index];
      const start = entry.colored[index];
      if (start >= part.vertexCount) continue;
      const end = Math.min(part.vertexCount, start + (maxVertices - written));
      writeVertexColors(
        part.part.slotIndices,
        part.part.shade,
        part.palette.labs,
        part.colors,
        start,
        end,
      );
      accumulatePartBounds(this.#three, part, start, end);
      entry.colored[index] = end;
      written += end - start;
      if (end === part.vertexCount) markColorsChanged(part);
    }
    return written;
  }

  /** Palette change: entries whose slots moved restart coloring; returns those entries. */
  refreshPalette(): MeshEntry[] {
    const { style, framePalette } = this.#palette();
    const changed: MeshEntry[] = [];
    for (const entry of this.#entries.values()) {
      let moved = false;
      for (let index = 0; index < entry.parts.length; index++) {
        if (entry.parts[index].palette.refresh(style, framePalette)) {
          entry.colored[index] = 0;
          moved = true;
        }
      }
      if (moved) changed.push(entry);
    }
    return changed;
  }
}
