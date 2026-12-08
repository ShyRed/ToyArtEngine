/**
 * Grass Field density grids (REN-38; M21 contract §12.1, §12.4): decoding a `grassField`'s
 * base64 density bytes, encoding them back, and painting them with a soft round brush. Pure and
 * three-free; the editor's grass brush and the Grass Field renderer share it, which is why it
 * lives in procgen (the editor never loads a render module, E7) and `@toyart/render` re-exports it.
 *
 * A grid is row-major: cell (column, row) covers field-local x ∈ [−size.x / 2 + column · cellM, …)
 * and z ∈ [−size.y / 2 + row · cellM, …), so row 0 is the field's −Z edge.
 *
 * @module
 */

/** A decoded density grid: `columns × rows` bytes (0 = no grass, 255 = full). */
export interface GrassDensityGrid {
  readonly columns: number;
  readonly rows: number;
  /** Cell edge, m. */
  readonly cellM: number;
  /** Row-major cell bytes. */
  readonly cells: Uint8Array;
}

/** The `grassField` fields a density grid depends on. */
export interface GrassDensitySource {
  readonly size: { readonly x: number; readonly y: number };
  readonly density: { readonly cellM: number; readonly data: string };
}

/** Columns and rows of a field of `size` with `cellM` cells: ceil(size / cellM) each, at least 1. */
export function grassGridSize(
  size: { readonly x: number; readonly y: number },
  cellM: number,
): { columns: number; rows: number } {
  const cell = cellM > 0 ? cellM : 1;
  return {
    columns: Math.max(1, Math.ceil(size.x / cell - 1e-9)),
    rows: Math.max(1, Math.ceil(size.y / cell - 1e-9)),
  };
}

/** The outcome of {@link decodeGrassDensity}. */
export type GrassDensityDecode =
  | { readonly ok: true; readonly grid: GrassDensityGrid }
  | { readonly ok: false; readonly expectedBytes: number; readonly actualBytes: number };

/**
 * The density grid of a field: `""` is full (255) everywhere; otherwise the base64 bytes, which
 * must hold exactly `columns × rows` cells (else `ok: false`, which the renderer reports as
 * TAE2025 and the field is ignored).
 */
export function decodeGrassDensity(source: GrassDensitySource): GrassDensityDecode {
  const { columns, rows } = grassGridSize(source.size, source.density.cellM);
  const expectedBytes = columns * rows;
  if (source.density.data === "") {
    return {
      ok: true,
      grid: {
        columns,
        rows,
        cellM: source.density.cellM,
        cells: new Uint8Array(expectedBytes).fill(255),
      },
    };
  }
  let cells: Uint8Array;
  try {
    cells = base64Bytes(source.density.data);
  } catch {
    return { ok: false, expectedBytes, actualBytes: 0 };
  }
  if (cells.length !== expectedBytes) {
    return { ok: false, expectedBytes, actualBytes: cells.length };
  }
  return { ok: true, grid: { columns, rows, cellM: source.density.cellM, cells } };
}

/** `cells` as the `density.data` string: `""` when every cell is 255, base64 otherwise. */
export function encodeGrassDensity(cells: Uint8Array): string {
  if (cells.every((value) => value === 255)) return "";
  let binary = "";
  for (let i = 0; i < cells.length; i++) binary += String.fromCharCode(cells[i]);
  return btoa(binary);
}

/**
 * Paints `grid` with a round brush and writes the result into `out` (which may be `grid.cells`):
 * cells whose centre lies within `radius` m of `centre` (field-local x, z) move towards 255
 * (`strength` > 0, paint) or 0 (`strength` < 0, erase) by `|strength| × 255 × falloff`, where the
 * falloff is a smoothstep from 1 at the centre to 0 at the rim. Returns `out`; allocation-free.
 */
export function paintDensity(
  grid: GrassDensityGrid,
  centre: { readonly x: number; readonly z: number },
  radius: number,
  strength: number,
  out: Uint8Array,
): Uint8Array {
  if (out !== grid.cells) out.set(grid.cells);
  if (!(radius > 0) || strength === 0) return out;
  const halfX = (grid.columns * grid.cellM) / 2;
  const halfZ = (grid.rows * grid.cellM) / 2;
  const first = (value: number) => Math.max(0, Math.floor(value / grid.cellM));
  const c0 = first(centre.x - radius + halfX),
    c1 = Math.min(grid.columns - 1, first(centre.x + radius + halfX));
  const r0 = first(centre.z - radius + halfZ),
    r1 = Math.min(grid.rows - 1, first(centre.z + radius + halfZ));
  const amount = Math.max(-1, Math.min(1, strength)) * 255;
  for (let row = r0; row <= r1; row++) {
    const z = (row + 0.5) * grid.cellM - halfZ - centre.z;
    for (let column = c0; column <= c1; column++) {
      const x = (column + 0.5) * grid.cellM - halfX - centre.x;
      const d = Math.sqrt(x * x + z * z) / radius;
      if (d >= 1) continue;
      const t = 1 - d;
      const falloff = t * t * (3 - 2 * t);
      const index = row * grid.columns + column;
      const value = out[index] + amount * falloff;
      out[index] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
    }
  }
  return out;
}

/** Mean density (0–1) of the cells inside the field-local rectangle [x0, x1) × [z0, z1). */
export function densityCoverage(
  grid: GrassDensityGrid,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  const halfX = (grid.columns * grid.cellM) / 2;
  const halfZ = (grid.rows * grid.cellM) / 2;
  const c0 = Math.max(0, Math.floor((x0 + halfX) / grid.cellM));
  const c1 = Math.min(grid.columns, Math.ceil((x1 + halfX) / grid.cellM));
  const r0 = Math.max(0, Math.floor((z0 + halfZ) / grid.cellM));
  const r1 = Math.min(grid.rows, Math.ceil((z1 + halfZ) / grid.cellM));
  let sum = 0;
  let count = 0;
  for (let row = r0; row < r1; row++) {
    for (let column = c0; column < c1; column++) {
      sum += grid.cells[row * grid.columns + column];
      count++;
    }
  }
  return count === 0 ? 0 : sum / (count * 255);
}

function base64Bytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
