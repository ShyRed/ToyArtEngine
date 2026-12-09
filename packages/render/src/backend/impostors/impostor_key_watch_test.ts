import { assertEquals } from "@std/assert";
import { ImpostorKeyWatch } from "./impostor_key_watch.ts";

/** A direction at `elevationDeg` above the horizon and `azimuthDeg` around the up axis. */
function direction(elevationDeg: number, azimuthDeg: number) {
  const e = (elevationDeg * Math.PI) / 180, a = (azimuthDeg * Math.PI) / 180;
  return { x: Math.cos(e) * Math.sin(a), y: Math.sin(e), z: Math.cos(e) * Math.cos(a) };
}

Deno.test("ImpostorKeyWatch: the first key is recorded without a re-bake; a zero key is ignored", () => {
  const watch = new ImpostorKeyWatch();
  assertEquals(watch.check({ x: 0, y: 0, z: 0 }), false);
  assertEquals(watch.check(direction(55, 30)), false);
  assertEquals(watch.check(direction(55, 30)), false);
});

Deno.test("ImpostorKeyWatch: a turn past 15° asks once, then not again while it holds", () => {
  const watch = new ImpostorKeyWatch();
  watch.check(direction(55, 0));
  assertEquals(watch.check(direction(55, 10)), false, "10° of azimuth at 55° is under 15°");
  const turned = direction(55, 60);
  const asked = [watch.check(turned), watch.check(turned), watch.check(turned)];
  assertEquals(asked, [true, false, false], "one turn, one re-bake");
  assertEquals(watch.check(direction(42, 60)), false, "13° of elevation is under 15°");
  assertEquals(watch.check(direction(25, 60)), true, "30° from the recorded key");
});
