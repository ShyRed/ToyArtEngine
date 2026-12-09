import { assertEquals } from "@std/assert";
import { impostorsNeedRebake } from "./impostor_rebake.ts";

const turned = (deg: number) => {
  const r = (deg * Math.PI) / 180;
  return { x: Math.sin(r), y: -Math.cos(r), z: 0 };
};

Deno.test("impostorsNeedRebake: only a key light turn of more than 15° re-bakes", () => {
  const baked = turned(0);
  assertEquals(impostorsNeedRebake(baked, turned(0)), false);
  assertEquals(impostorsNeedRebake(baked, turned(14.9)), false);
  assertEquals(impostorsNeedRebake(baked, turned(15.1)), true);
  assertEquals(impostorsNeedRebake(baked, turned(-40)), true);
  // Length does not matter; a zero direction never re-bakes.
  assertEquals(impostorsNeedRebake({ x: 0, y: -5, z: 0 }, turned(10)), false);
  assertEquals(impostorsNeedRebake(baked, { x: 0, y: 0, z: 0 }), false);
});
