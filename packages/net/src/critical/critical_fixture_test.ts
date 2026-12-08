/**
 * The Critical Data fixture (M12 §11.2, QA-06): the committed bytes of `testdata/critical-data.json`
 * are the encoding of the fixture message, decode back to it through the generated protocol, and
 * the built-in payloads decode into the `@toyart/core` types with the documented unit conversions.
 * The C# half (`CriticalDataFixtureTests`) decodes the same bytes on the server.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { findOutput } from "@toyart/core";
import { decodeMessage, encodeMessage } from "../generated/protocol_codec.g.ts";
import { decodeCriticalChunk } from "./critical_decode.ts";
import { criticalFixtureMessage, toHex } from "./testdata/critical_fixture.ts";

const fixture = JSON.parse(
  await Deno.readTextFile(new URL("./testdata/critical-data.json", import.meta.url)),
);
const expected = fixture.expected;

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.split(" "), (part) => parseInt(part, 16));
}

Deno.test("the committed bytes are the fixture message and decode back to it", () => {
  const message = { type: "CriticalData" as const, data: criticalFixtureMessage() };
  assertEquals(toHex(encodeMessage(message)), fixture.msgpack);
  assertEquals(decodeMessage(fromHex(fixture.msgpack)), message);
});

Deno.test("the fixture decodes into terrain, layout and placements in metres and radians", () => {
  const decoded = decodeMessage(fromHex(fixture.msgpack));
  if (decoded.type !== "CriticalData") throw new Error(decoded.type);
  const chunk = decodeCriticalChunk(decoded.data, { formats: new Map(), onUnknownTag: () => {} });
  assertEquals(chunk.chunk, { x: expected.chunkX, z: expected.chunkZ });
  assertEquals(chunk.revision, expected.revision);
  assertEquals(chunk.recipe, expected.recipe);
  assertEquals(chunk.outputs.map((output) => output.stepId), ["terrain", "layout", "placements"]);
  assertEquals(chunk.outputs[2].generatorVersion, 2);
  assertEquals(chunk.outputs[2].seed, 4000000000);

  const terrain = findOutput(chunk, "terrain")!.data;
  assertEquals(terrain.samples, 3);
  assertEquals([...terrain.heights], expected.terrain.heights);
  assertEquals([...terrain.materials], expected.terrain.materials);
  assertEquals(terrain.materialNames, expected.terrain.materialNames);

  const layout = findOutput(chunk, "layout")!.data;
  assertEquals(layout.cellSize, 4);
  assertEquals(layout.origin, { x: 8, z: 16 });
  assertEquals([layout.floorY, layout.wallHeight], [0.25, 2.5]);
  assertEquals([...layout.cells], expected.layout.cells);
  assertEquals(layout.rooms, expected.layout.rooms);
  assertEquals([layout.floorKit, layout.wallKit], ["kit.wood-floor", "kit.stone-wall"]);

  const objects = findOutput(chunk, "placements")!.data.objects;
  assertEquals(objects.map((object) => object.type), ["spawnPoint", "tree", "chest"]);
  assertEquals(objects[1].position, { x: 32.5, y: 1.25, z: 40.125 });
  assertAlmostEquals(objects[0].yaw, Math.PI / 2, 1e-9);
  assertAlmostEquals(objects[1].yaw, Math.PI, 1e-9);
  assertEquals(objects[0].proxy, { kind: "none" });
  assertEquals(objects[1].proxy, { kind: "capsule", radius: 0.4, height: 3 });
  assertEquals(objects[2].proxy, { kind: "box", size: { x: 1, y: 0.75, z: 0.5 } });
  assertEquals(objects[2].loot, "loot.chest-small");
  assertEquals(objects[1].variantSeed, 99);
});
