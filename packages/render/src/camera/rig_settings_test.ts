import { assertEquals, assertStrictEquals } from "@std/assert";
import { type ComponentData, createData, type DeepPartial } from "@toyart/core";
import { Camera } from "../components.ts";
import { type FollowSettings, resolveFollowSettings } from "./rig_settings.ts";

function camera(
  data: DeepPartial<ComponentData<typeof Camera>> = {},
): ComponentData<typeof Camera> {
  return createData(Camera.fields, data);
}

function settings(): FollowSettings {
  return { distance: 0, minPitchDeg: 0, maxPitchDeg: 0, stiffness: 0, damping: 0 };
}

Deno.test("resolveFollowSettings: without rigSettings, follow and orbit use CAMERA_RIG_DEFAULTS.follow", () => {
  for (const rig of ["follow", "orbit"] as const) {
    assertEquals(resolveFollowSettings(settings(), camera(), rig), {
      distance: 6,
      minPitchDeg: -20,
      maxPitchDeg: 60,
      stiffness: 120,
      damping: 20,
    });
  }
});

Deno.test("resolveFollowSettings: the free rig uses its own pitch limits (±89°)", () => {
  const out = resolveFollowSettings(settings(), camera(), "free");
  assertEquals([out.minPitchDeg, out.maxPitchDeg], [-89, 89]);
});

Deno.test("resolveFollowSettings: rigSettings override distance, pitch limits and the spring", () => {
  const out = resolveFollowSettings(
    settings(),
    camera({
      rigSettings: { distance: 9, minPitchDeg: -5, maxPitchDeg: 30, stiffness: 50, damping: 8 },
    }),
    "follow",
  );
  assertEquals(out, { distance: 9, minPitchDeg: -5, maxPitchDeg: 30, stiffness: 50, damping: 8 });
});

Deno.test("resolveFollowSettings: an inverted pitch range falls back to the defaults' range, the rest stays", () => {
  const data = camera({
    rigSettings: { distance: 4, minPitchDeg: 40, maxPitchDeg: 10, damping: 30 },
  });
  assertEquals(resolveFollowSettings(settings(), data, "orbit"), {
    distance: 4,
    minPitchDeg: -20,
    maxPitchDeg: 60,
    stiffness: 120,
    damping: 30,
  });
  const free = resolveFollowSettings(settings(), data, "free");
  assertEquals([free.minPitchDeg, free.maxPitchDeg], [-89, 89]);
});

Deno.test("resolveFollowSettings: writes and returns `out` (no new object)", () => {
  const out = settings();
  assertStrictEquals(resolveFollowSettings(out, camera(), "follow"), out);
});
