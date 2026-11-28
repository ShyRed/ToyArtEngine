import { assertEquals, assertThrows } from "@std/assert";
import { createSimulation, isToyArtError } from "@toyart/core";
import { MATERIAL_FAMILIES } from "@toyart/style";
import { Camera, Light, Mesh } from "./components.ts";
import { createRenderPlugin } from "./render_plugin.ts";

function headlessWorld() {
  return createSimulation({ plugins: [createRenderPlugin({ mode: "headless" })] }).world;
}

Deno.test("components: names are mesh, camera and light", () => {
  assertEquals([Mesh.name, Camera.name, Light.name], ["mesh", "camera", "light"]);
});

Deno.test("components: every field has a doc string on the Component itself", () => {
  for (const definition of [Mesh, Camera, Light]) {
    assertEquals(definition.doc.length > 0, true, definition.name);
  }
});

Deno.test("mesh: schema defaults fill a minimal spawn", () => {
  const world = headlessWorld();
  const entity = world.spawn({ transform: {}, mesh: {} });
  assertEquals(entity.mesh, {
    shape: "roundedBox",
    size: { x: 1, y: 1, z: 1 },
    cornerRadius: 0.08,
    color: "cream",
    family: "vinyl",
    offset: {
      position: { x: 0, y: 0, z: 0 },
      rotationDeg: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
    castShadow: true,
    receiveShadow: true,
    layer: "props",
  });
});

Deno.test("mesh: the family enum lists every material family in documentation order", () => {
  const family = Mesh.fields.family;
  assertEquals(family.kind, "enum");
  assertEquals(family.values, MATERIAL_FAMILIES);
});

Deno.test("mesh: an unknown shape or a negative corner radius is rejected with TAE1003", () => {
  const world = headlessWorld();
  const error = assertThrows(() =>
    world.spawn({
      transform: {},
      // @ts-expect-error "blob" is not a mesh shape.
      mesh: { shape: "blob", cornerRadius: -1 },
    })
  );
  assertEquals(isToyArtError(error, "TAE1003"), true);
  const paths = (error as { problems: readonly { path: string }[] }).problems.map((p) => p.path);
  assertEquals(paths.some((path) => path.endsWith("mesh.shape")), true, paths.join(", "));
  assertEquals(paths.some((path) => path.endsWith("mesh.cornerRadius")), true, paths.join(", "));
});

Deno.test("camera: defaults follow nothing, zoom 1, no extra yaw, active", () => {
  const world = headlessWorld();
  const entity = world.spawn({ camera: {} });
  assertEquals(entity.camera, {
    follow: null,
    zoom: 1,
    yawDeg: 0,
    active: true,
    rig: "auto",
    pitchDeg: 0,
    priority: 0,
    collision: true,
    lookInput: false,
    trauma: 0,
    zoomPunch: 0,
    blendSeconds: 0.5,
  });
});

Deno.test("camera: zoom outside 0.5..2 is rejected with TAE1003", () => {
  const world = headlessWorld();
  const error = assertThrows(() => world.spawn({ camera: { zoom: 3 } }));
  assertEquals(isToyArtError(error, "TAE1003"), true);
});

Deno.test("camera: rigSettings fill the follow defaults; bounds stay as given", () => {
  const world = headlessWorld();
  const entity = world.spawn({
    camera: {
      rig: "follow",
      rigSettings: { distance: 9 },
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 12, z: 0 } },
    },
  });
  assertEquals(entity.camera.rigSettings, {
    distance: 9,
    minPitchDeg: -20,
    maxPitchDeg: 60,
    stiffness: 120,
    damping: 20,
  });
  assertEquals(entity.camera.bounds, { min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 12, z: 0 } });
});

Deno.test("camera: out-of-range trauma, zoomPunch, rigSettings and an unknown rig are rejected with TAE1003", () => {
  const world = headlessWorld();
  for (
    const camera of [
      { trauma: 1.5 },
      { zoomPunch: -0.1 },
      { blendSeconds: -1 },
      { rigSettings: { distance: 0.1 } },
      { rigSettings: { maxPitchDeg: 95 } },
      { rig: "cinematic" },
    ]
  ) {
    const error = assertThrows(() => world.spawn({ camera: camera as never }));
    assertEquals(isToyArtError(error, "TAE1003"), true, JSON.stringify(camera));
  }
});

Deno.test("light: defaults are a warm point light", () => {
  const world = headlessWorld();
  const entity = world.spawn({ transform: {}, light: {} });
  assertEquals(entity.light, {
    kind: "point",
    color: "#FFD9A0",
    intensity: 5,
    range: 6,
    angleDeg: 45,
    castShadow: false,
  });
});

Deno.test("light: a spot cone outside 1..89 degrees is rejected with TAE1003", () => {
  const world = headlessWorld();
  const error = assertThrows(() => world.spawn({ light: { kind: "spot", angleDeg: 90 } }));
  assertEquals(isToyArtError(error, "TAE1003"), true);
});

Deno.test("components: data is plain JSON (invariant 1)", () => {
  const world = headlessWorld();
  const entity = world.spawn({
    transform: {},
    mesh: { shape: "torus", color: "#123456" },
    camera: { zoom: 1.5 },
    light: { kind: "spot" },
  });
  for (const value of [entity.mesh, entity.camera, entity.light]) {
    assertEquals(JSON.parse(JSON.stringify(value)), value);
  }
});
