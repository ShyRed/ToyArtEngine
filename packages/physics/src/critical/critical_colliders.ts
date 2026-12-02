/**
 * Collider builders for decoded Critical Data (PHY-21, PHY-23; M12 contract §13.2, ADR 0085):
 * pure functions from the core types of `@toyart/core` (`TerrainField`, `ProxyShapeData`,
 * `LayoutGrid`) to `collider` Component data. The engine's `engine.criticalContent` System spawns
 * runtime Entities with them; collision on generated Levels comes from these colliders only
 * (invariant 6), never from dressed meshes.
 *
 * @module
 */

import {
  type ComponentTypes,
  createData,
  CRITICAL_CHUNK_SIZE_M,
  LAYOUT_CELL,
  type LayoutGrid,
  type ProxyShapeData,
  type TerrainField,
  type Vec3,
} from "@toyart/core";
import { Collider } from "../components/collider.ts";

/** The `collider` Component's data. */
export type ColliderData = ComponentTypes["collider"];

/** Options of {@link heightfieldFromTerrain}. */
export interface HeightfieldOptions {
  /**
   * Sample stride (1 = every sample). A stride that does not divide `samples − 1` falls back to 1,
   * so the heightfield always covers the whole Chunk with equal spacing.
   */
  readonly stride?: number;
}

/** One wall collider box in Chunk-local metres: centre and full size. */
export interface WallBox {
  readonly center: Vec3;
  readonly size: Vec3;
}

/**
 * `collider` data with a heightfield of the terrain: rows = columns = samples (z rows, x columns,
 * like {@link TerrainField.heights}), size `{ 64, 1, 64 }`, centred on its Entity. Place the Entity
 * at the Chunk centre with y 0 and the heights are World heights.
 */
export function heightfieldFromTerrain(
  terrain: TerrainField,
  options: HeightfieldOptions = {},
): ColliderData {
  const samples = terrain.samples;
  const requested = Math.max(1, Math.floor(options.stride ?? 1));
  const stride = (samples - 1) % requested === 0 ? requested : 1;
  const count = (samples - 1) / stride + 1;
  const heights: number[] = new Array(count * count);
  for (let row = 0; row < count; row++) {
    const sourceRow = row * stride * samples;
    for (let column = 0; column < count; column++) {
      heights[row * count + column] = terrain.heights[sourceRow + column * stride];
    }
  }
  return createData(Collider.fields, {
    shape: {
      kind: "heightfield",
      rows: count,
      columns: count,
      heights,
      size: { x: CRITICAL_CHUNK_SIZE_M, y: 1, z: CRITICAL_CHUNK_SIZE_M },
    },
  });
}

/**
 * `collider` data of a Gameplay Object's proxy: box full size, sphere radius, capsule radius and
 * full height (cylinder plus caps); `none` gives null. The object's position is where it stands,
 * so the shape is lifted by half its height (`offset.position.y`) to rest on the ground.
 */
export function proxyCollider(proxy: ProxyShapeData): ColliderData | null {
  switch (proxy.kind) {
    case "none":
      return null;
    case "box":
      return createData(Collider.fields, {
        shape: { kind: "box", size: { x: proxy.size.x, y: proxy.size.y, z: proxy.size.z } },
        offset: { position: { x: 0, y: proxy.size.y / 2, z: 0 } },
      });
    case "sphere":
      return createData(Collider.fields, {
        shape: { kind: "sphere", radius: proxy.radius },
        offset: { position: { x: 0, y: proxy.radius, z: 0 } },
      });
    case "capsule":
      return createData(Collider.fields, {
        shape: { kind: "capsule", radius: proxy.radius, height: proxy.height },
        offset: { position: { x: 0, y: proxy.height / 2, z: 0 } },
      });
  }
}

/**
 * The wall boxes of a layout: wall cells merged greedily along x per row, each box the full cell
 * footprint of its run, `wallHeight` tall with its base at `floorY`. Chunk-local metres.
 */
export function wallBoxes(layout: LayoutGrid): readonly WallBox[] {
  const boxes: WallBox[] = [];
  const { columns, rows, cellSize, cells } = layout;
  const centerY = layout.floorY + layout.wallHeight / 2;
  for (let row = 0; row < rows; row++) {
    let column = 0;
    while (column < columns) {
      if (cells[row * columns + column] !== LAYOUT_CELL.wall) {
        column++;
        continue;
      }
      const start = column;
      while (column < columns && cells[row * columns + column] === LAYOUT_CELL.wall) column++;
      const length = column - start;
      boxes.push({
        center: {
          x: layout.origin.x + (start + length / 2) * cellSize,
          y: centerY,
          z: layout.origin.z + (row + 0.5) * cellSize,
        },
        size: { x: length * cellSize, y: layout.wallHeight, z: cellSize },
      });
    }
  }
  return boxes;
}
