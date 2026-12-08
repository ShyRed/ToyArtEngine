import { assert, assertEquals } from "@std/assert";
import {
  decodeGrassDensity,
  densityCoverage,
  encodeGrassDensity,
  type GrassDensityGrid,
  grassGridSize,
  paintDensity,
} from "./grass_density.ts";

const field = (data = "", size = { x: 4, y: 2 }, cellM = 0.5) => ({
  size,
  density: { cellM, data },
});

function grid(): GrassDensityGrid {
  const decoded = decodeGrassDensity(field());
  if (!decoded.ok) throw new Error("decode");
  return decoded.grid;
}

Deno.test("grassGridSize: ceil(size / cellM) per axis, at least one cell", () => {
  assertEquals(grassGridSize({ x: 4, y: 2 }, 0.5), { columns: 8, rows: 4 });
  assertEquals(grassGridSize({ x: 4.1, y: 2 }, 0.5), { columns: 9, rows: 4 });
  assertEquals(grassGridSize({ x: 0.1, y: 0.1 }, 1), { columns: 1, rows: 1 });
});

Deno.test('decodeGrassDensity: "" is full everywhere; bytes round-trip through base64', () => {
  const full = grid();
  assertEquals(full.cells.length, 32);
  assert(full.cells.every((value) => value === 255));
  assertEquals(encodeGrassDensity(full.cells), "");
  const cells = new Uint8Array(32).map((_, i) => i * 7);
  const decoded = decodeGrassDensity(field(encodeGrassDensity(cells)));
  assert(decoded.ok);
  assertEquals(decoded.grid.cells, cells);
});

Deno.test("decodeGrassDensity: a grid that does not match size and cellM is refused (TAE2025)", () => {
  const short = decodeGrassDensity(field(encodeGrassDensity(new Uint8Array(31))));
  assertEquals(short, { ok: false, expectedBytes: 32, actualBytes: 31 });
  const broken = decodeGrassDensity(field("%%%"));
  assertEquals(broken.ok, false);
});

Deno.test("paintDensity: erases around the centre with a soft rim, paints back, writes out", () => {
  const source = grid();
  const out = new Uint8Array(source.cells.length);
  paintDensity(source, { x: 0, z: 0 }, 1, -1, out);
  // The four cells around the centre lose the most; cells beyond the radius keep 255.
  const centreCell = 2 * 8 + 4;
  assert(out[centreCell] < 100, `${out[centreCell]}`);
  assertEquals(out[0], 255);
  assert(source.cells.every((value) => value === 255), "the source grid is not touched");
  const repainted = paintDensity({ ...source, cells: out }, { x: 0, z: 0 }, 1, 1, out);
  assertEquals(repainted[centreCell], 255);
});

Deno.test("paintDensity: strength scales the change; a brush outside the field changes nothing", () => {
  const source = grid();
  const half = paintDensity(source, { x: 0, z: 0 }, 1, -0.5, new Uint8Array(32));
  const full = paintDensity(source, { x: 0, z: 0 }, 1, -1, new Uint8Array(32));
  assert(half[20] > full[20]);
  const outside = paintDensity(source, { x: 10, z: 10 }, 1, -1, new Uint8Array(32));
  assertEquals(outside, source.cells);
});

Deno.test("densityCoverage: mean density of the cells under a rectangle", () => {
  const cells = new Uint8Array(32);
  cells.fill(255, 0, 16); // the two rows on the −Z side
  const half = { columns: 8, rows: 4, cellM: 0.5, cells };
  assertEquals(densityCoverage(half, -2, -1, 2, 1), 0.5);
  assertEquals(densityCoverage(half, -2, -1, 2, 0), 1);
  assertEquals(densityCoverage(half, 5, 5, 6, 6), 0);
});
