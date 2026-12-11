import { assertEquals, assertRejects, assertStrictEquals } from "@std/assert";
import { createSimulation, isToyArtError } from "@toyart/core";
import { createRenderPlugin } from "./render_plugin.ts";
import { emptyRenderPassReport } from "./render_passes.ts";

/** The M03 §11.1 render rows: System, phase and declared ordering. */
const RENDER_SYSTEMS = [
  { name: "render.snapshot", phase: "postTick" },
  { name: "render.quality", phase: "preRender" },
  { name: "render.style", phase: "preRender" },
  { name: "render.sync", phase: "preRender" },
  { name: "render.skinning", phase: "preRender" },
  { name: "render.particles", phase: "preRender" },
  { name: "render.camera", phase: "preRender" },
  { name: "render.lights", phase: "preRender" },
  { name: "render.cull", phase: "preRender" },
  { name: "render.draw", phase: "render" },
];

function renderSystemsOf(mode: "headless" | "browser") {
  const simulation = createSimulation({ plugins: [createRenderPlugin({ mode })] });
  const systems = simulation.registry.systems();
  return { simulation, systems, render: systems.filter((system) => system.plugin === "render") };
}

Deno.test("render plugin: browser mode registers exactly the §11.1 render Systems, in order", () => {
  const { render } = renderSystemsOf("browser");
  assertEquals(
    render.map(({ name, phase }) => ({ name, phase })),
    RENDER_SYSTEMS,
  );
});

Deno.test("render plugin: render.snapshot runs after core.hierarchy in postTick", () => {
  const { systems } = renderSystemsOf("browser");
  const postTick = systems.filter((system) => system.phase === "postTick").map((s) => s.name);
  const hierarchy = postTick.indexOf("core.hierarchy");
  const snapshot = postTick.indexOf("render.snapshot");
  assertEquals(hierarchy >= 0 && snapshot > hierarchy, true, postTick.join(", "));
});

Deno.test("render plugin: the printed schedule shows the render ordering", () => {
  const { simulation } = renderSystemsOf("browser");
  const lines = simulation.describeSchedule().split("\n").filter((line) =>
    line.includes(" render.")
  );
  const cells = lines.map((line) => line.split(/\s{2,}/));
  assertEquals(
    cells.map((row) => [row[0], row[2], row[4] ?? ""]),
    [
      ["postTick", "render.snapshot", "after core.hierarchy"],
      ["preRender", "render.quality", ""],
      ["preRender", "render.style", "after render.quality"],
      ["preRender", "render.sync", "after render.style"],
      ["preRender", "render.skinning", "after render.sync, before render.particles"],
      ["preRender", "render.particles", "after render.sync"],
      ["preRender", "render.camera", "after render.sync"],
      ["preRender", "render.lights", "after render.camera"],
      ["preRender", "render.cull", "after render.lights"],
      ["render", "render.draw", ""],
    ],
  );
});

Deno.test("render plugin: headless mode registers no Systems, only the Components and events", () => {
  const { simulation, render } = renderSystemsOf("headless");
  assertEquals(render, []);
  assertEquals(
    simulation.registry.events().find((event) => event.name === "particleBurst")?.plugin,
    "render",
  );
  const components = simulation.registry.components()
    .filter((component) => component.plugin === "render")
    .map((component) => component.name);
  assertEquals(components, [
    "mesh",
    "camera",
    "light",
    "readability",
    "paperCutout",
    "parallaxLayer",
    "particleEmitter",
    "feltTufts",
    "model",
    "water",
    "groupCamera",
    "groupCameraTarget",
    "decal",
    "grassField",
    "grassBender",
    "shaftCard",
    "contactShadow",
  ]);
});

Deno.test("render plugin: headless mode has no renderer, start or stop", () => {
  const plugin = createRenderPlugin({ mode: "headless" });
  assertEquals(plugin.name, "render");
  assertStrictEquals(plugin.renderer, undefined);
  assertStrictEquals(plugin.start, undefined);
  assertStrictEquals(plugin.stop, undefined);
});

Deno.test("render plugin: browser mode registers the same Components as headless", () => {
  const { simulation } = renderSystemsOf("browser");
  const components = simulation.registry.components()
    .filter((component) => component.plugin === "render")
    .map((component) => component.name);
  assertEquals(components, [
    "mesh",
    "camera",
    "light",
    "readability",
    "paperCutout",
    "parallaxLayer",
    "particleEmitter",
    "feltTufts",
    "model",
    "water",
    "groupCamera",
    "groupCameraTarget",
    "decal",
    "grassField",
    "grassBender",
    "shaftCard",
    "contactShadow",
  ]);
});

Deno.test("renderer: exists from creation, with no backend and no canvas before start()", () => {
  const plugin = createRenderPlugin({ mode: "browser", renderer: "webgl2", quality: "low" });
  const renderer = plugin.renderer!;
  assertEquals(renderer.backend, "none");
  assertStrictEquals(renderer.canvas, null);
  assertEquals(renderer.stats, {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    objects: 0,
    programs: 0,
    nodeBuilds: 0,
    pipelinesCreated: 0,
    pipelines: 0,
    pipelinesSinceWarmUp: 0,
    passes: emptyRenderPassReport(),
    materials: 0,
    gpuMs: null,
    scale: 1,
    generated: {
      batches: 0,
      instances: 0,
      visibleInstances: 0,
      staticBatches: 0,
      pendingJobs: 0,
      appliedJobs: 0,
    },
    owners: { batches: 0, owners: 0, drawnOwners: 0 },
  });
  assertEquals([renderer.adapter, renderer.quality, renderer.qualitySwitching], [
    "unknown",
    "low",
    false,
  ]);
  assertEquals(renderer.frameTimes(), []);
});

Deno.test("renderer: capture and capturePixels reject with TAE2002 before start()", async () => {
  const renderer = createRenderPlugin({ mode: "browser" }).renderer!;
  const captureError = await assertRejects(() => renderer.capture());
  assertEquals(isToyArtError(captureError, "TAE2002"), true);
  const pixelsError = await assertRejects(() => renderer.capturePixels({ width: 64, height: 64 }));
  assertEquals(isToyArtError(pixelsError, "TAE2002"), true);
});

Deno.test("render Systems are no-ops before start() (REN-02 itself: backend/render_backend_test.ts)", () => {
  const plugin = createRenderPlugin({ mode: "browser" });
  const simulation = createSimulation({ plugins: [plugin] });
  const world = simulation.world;
  const toy = world.spawn({
    transform: { position: { x: 1, y: 2, z: 3 } },
    mesh: { shape: "sphere", color: "coral" },
  });
  const camera = world.spawn({ transform: {}, camera: { follow: toy.id } });
  const light = world.spawn({ transform: {}, light: {} });
  const before = JSON.stringify([world.get(toy.id), world.get(camera.id), world.get(light.id)]);
  simulation.step(5);
  simulation.advance(1 / 60);
  const after = JSON.stringify([world.get(toy.id), world.get(camera.id), world.get(light.id)]);
  assertEquals(after, before);
  assertStrictEquals(plugin.renderer!.objectOf(toy), undefined);
});

Deno.test("render plugin: stop() before start() is harmless", () => {
  const plugin = createRenderPlugin({ mode: "browser" });
  plugin.stop!();
  assertEquals(plugin.renderer!.backend, "none");
});

Deno.test("the M03, M04, M13, M16 and M21 render Components are visual (outside the default hashWorld set)", () => {
  const { simulation } = renderSystemsOf("headless");
  const visual = simulation.registry.components()
    .filter((component) => component.plugin === "render" && component.visual)
    .map((component) => component.name);
  assertEquals(visual, [
    "readability",
    "paperCutout",
    "parallaxLayer",
    "particleEmitter",
    "feltTufts",
    "model",
    "water",
    "decal",
    "grassField",
    "grassBender",
    "shaftCard",
    "contactShadow",
  ]);
});
