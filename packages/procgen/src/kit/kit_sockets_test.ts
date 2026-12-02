import { assertEquals } from "@std/assert";
import { createData } from "@toyart/core";
import { KIT_PIECE_PARAMS, type KitPieceParams } from "./kit_piece_params.ts";
import { kitSockets } from "./kit_sockets.ts";

const params = (overrides: Partial<KitPieceParams>): KitPieceParams =>
  ({ ...createData(KIT_PIECE_PARAMS), ...overrides }) as KitPieceParams;

Deno.test("edge sockets point outwards at half height; top and bottom at the face centers", () => {
  const sockets = kitSockets(params({ cellSize: 2, height: 1 }));
  assertEquals(sockets.map((s) => s.name), ["north", "east", "south", "west", "top", "bottom"]);
  assertEquals(sockets[0], {
    name: "north",
    position: { x: 0, y: 0.5, z: -1 },
    normal: { x: 0, y: 0, z: -1 },
  });
  assertEquals(sockets[3].normal, { x: -1, y: 0, z: 0 });
  assertEquals(sockets[5].position, { x: 0, y: 0, z: 0 });
});

Deno.test("walls with an opening add an opening socket on the front face", () => {
  const door = kitSockets(params({ piece: "wall", opening: "door", height: 1, thickness: 0.2 }));
  const opening = door.find((s) => s.name === "opening")!;
  assertEquals(opening.normal, { x: 0, y: 0, z: 1 });
  assertEquals(opening.position.z, 0.1);
  const floor = kitSockets(params({ piece: "floor", opening: "door" }));
  assertEquals(floor.some((s) => s.name === "opening"), false);
});
