/**
 * What `runRecipe` takes from a Chunk's Critical Data (M12 contract §12.2): the first terrain (so
 * placed instances sit on the ground), and the avoid shapes of the gameplay layer (proxies of
 * Gameplay Objects, layout walls) so cosmetic scatter keeps clear of them automatically.
 *
 * The Level Recipe Entity is centred on its Chunk, so Recipe-local x, z plus 32 m are Chunk-local.
 *
 * @module
 */

import {
  CRITICAL_CHUNK_SIZE_M,
  type CriticalOutputData,
  type GameplayObject,
  LAYOUT_CELL,
  type LayoutGrid,
  type ProxyShapeData,
  type TerrainField,
} from "@toyart/core";
import type { AvoidShape } from "../recipes/recipe_document.ts";

/** TUNED: scatter keeps this much clear around a Gameplay Object's proxy footprint, metres. */
export const CRITICAL_AVOID_MARGIN = 0.25;

/** Recipe-local x, z → Chunk-local: the Level Recipe Entity sits at the Chunk centre. */
export const CHUNK_CENTRE_OFFSET = CRITICAL_CHUNK_SIZE_M / 2;

/** Critical outputs by step id, as `RecipeInput.critical` carries them. */
export type CriticalInput = Readonly<Record<string, CriticalOutputData>>;

/** The first terrain output (in step order), or undefined. */
export function firstTerrain(critical: CriticalInput | undefined): TerrainField | undefined {
  for (const output of Object.values(critical ?? {})) {
    if (output.kind === "terrain") return output.data;
  }
  return undefined;
}

/** The first layout output (in step order), or undefined. */
export function firstLayout(critical: CriticalInput | undefined): LayoutGrid | undefined {
  for (const output of Object.values(critical ?? {})) {
    if (output.kind === "layout") return output.data;
  }
  return undefined;
}

/** True for floor, corridor and door cells. */
export function isWalkableCell(cell: number): boolean {
  return cell === LAYOUT_CELL.floor || cell === LAYOUT_CELL.corridor || cell === LAYOUT_CELL.door;
}

/**
 * The avoid shapes of every Gameplay Object with a proxy (a circle of its footprint radius plus
 * {@link CRITICAL_AVOID_MARGIN}) and of every layout's wall cells (one rect per run of walls in a
 * row), in Recipe-local XZ.
 */
export function criticalAvoidShapes(critical: CriticalInput | undefined): AvoidShape[] {
  const shapes: AvoidShape[] = [];
  for (const output of Object.values(critical ?? {})) {
    if (output.kind === "placements") {
      for (const object of output.data.objects) {
        const circle = proxyCircle(object);
        if (circle !== null) shapes.push(circle);
      }
    } else if (output.kind === "layout") {
      shapes.push(...wallRects(output.data));
    }
  }
  return shapes;
}

/** The footprint radius of a proxy in XZ (a box's half diagonal), metres; 0 for none. */
export function proxyFootprintRadius(proxy: ProxyShapeData): number {
  switch (proxy.kind) {
    case "none":
      return 0;
    case "box":
      return Math.hypot(proxy.size.x, proxy.size.z) / 2;
    case "sphere":
    case "capsule":
      return proxy.radius;
  }
}

function proxyCircle(object: GameplayObject): AvoidShape | null {
  if (object.proxy.kind === "none") return null;
  return {
    kind: "circle",
    center: {
      x: object.position.x - CHUNK_CENTRE_OFFSET,
      y: object.position.z - CHUNK_CENTRE_OFFSET,
    },
    radius: proxyFootprintRadius(object.proxy) + CRITICAL_AVOID_MARGIN,
  };
}

/** One rect per horizontal run of wall cells. */
function wallRects(layout: LayoutGrid): AvoidShape[] {
  const rects: AvoidShape[] = [];
  const x0 = layout.origin.x - CHUNK_CENTRE_OFFSET;
  const z0 = layout.origin.z - CHUNK_CENTRE_OFFSET;
  for (let row = 0; row < layout.rows; row++) {
    let column = 0;
    while (column < layout.columns) {
      if (layout.cells[row * layout.columns + column] !== LAYOUT_CELL.wall) {
        column++;
        continue;
      }
      const start = column;
      while (
        column < layout.columns && layout.cells[row * layout.columns + column] === LAYOUT_CELL.wall
      ) column++;
      rects.push({
        kind: "rect",
        min: { x: x0 + start * layout.cellSize, y: z0 + row * layout.cellSize },
        max: { x: x0 + column * layout.cellSize, y: z0 + (row + 1) * layout.cellSize },
      });
    }
  }
  return rects;
}
