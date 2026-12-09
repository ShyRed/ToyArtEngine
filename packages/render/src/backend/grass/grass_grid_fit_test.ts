import { assert, assertEquals } from "@std/assert";
import { encodeGrassDensity } from "@toyart/procgen";
import { decodeFittedGrassDensity, GRASS_MAX_GRID_EDGE } from "./grass_grid_fit.ts";

Deno.test("decodeFittedGrassDensity: a 500 m field at cellM 0.05 decodes within the texture limit", () => {
  const decoded = decodeFittedGrassDensity({
    size: { x: 500, y: 500 },
    density: { cellM: 0.05, data: "" },
  });
  assert(decoded.ok);
  assert(decoded.grid.columns <= GRASS_MAX_GRID_EDGE, `${decoded.grid.columns} columns`);
  assert(decoded.grid.rows <= GRASS_MAX_GRID_EDGE, `${decoded.grid.rows} rows`);
  assertEquals(decoded.grid.cells.length, decoded.grid.columns * decoded.grid.rows);
  assertEquals(decoded.grid.cellM, 0.05 * 3); // 10000 cells → factor 3
  assertEquals(decoded.grid.cells[0], 255);
});

Deno.test("decodeFittedGrassDensity: a painted grid keeps the first cell of each block", () => {
  const cells = new Uint8Array(8 * 4);
  for (let i = 0; i < cells.length; i++) cells[i] = i;
  const source = {
    size: { x: 8, y: 4 },
    density: { cellM: 1, data: encodeGrassDensity(cells) },
  };
  const decoded = decodeFittedGrassDensity(source, 4);
  assert(decoded.ok);
  assertEquals([decoded.grid.columns, decoded.grid.rows, decoded.grid.cellM], [4, 2, 2]);
  assertEquals([...decoded.grid.cells], [0, 2, 4, 6, 16, 18, 20, 22]);
});

Deno.test("decodeFittedGrassDensity: a grid within the limit decodes unchanged; a bad one stays invalid", () => {
  const fits = decodeFittedGrassDensity({
    size: { x: 4, y: 4 },
    density: { cellM: 0.5, data: "" },
  });
  assert(fits.ok);
  assertEquals([fits.grid.columns, fits.grid.rows, fits.grid.cellM], [8, 8, 0.5]);
  const bad = decodeFittedGrassDensity(
    { size: { x: 8, y: 4 }, density: { cellM: 1, data: encodeGrassDensity(new Uint8Array(3)) } },
    4,
  );
  assertEquals(bad.ok, false);
});
