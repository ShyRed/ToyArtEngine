/**
 * Style write audit (M03 contract §1 U1, exit criterion 3): over full style sweeps (Diorama →
 * Storybook, → a 50/50 blend, Storybook → Diorama, a palette layer), with a Frame after every Tick,
 * stream B's render code builds no node: no material, mesh, light or node is created, no node slot,
 * `needsUpdate` or cache-keyed material property is written, nothing is added to or removed from
 * the scene, no `visible`, `castShadow` or shadow map size changes, and the scene's fog and
 * background nodes stay. Runs the real style uniforms, toy materials, render sync (hulls, blob
 * shadows) and lighting rig against a recording three.js stand-in.
 *
 * @module
 */

import { assertEquals, assertGreater } from "@std/assert";
import { createSimulation, vec3 } from "@toyart/core";
import { createStylePlugin, type StyleState } from "@toyart/style";
import { qualitySettings } from "../quality.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import { ColorResolver } from "./color_resolver.ts";
import { GeometryCache } from "./geometry_cache.ts";
import { LightingRig } from "./lighting_rig.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { RenderSync } from "./render_sync.ts";
import type { SyncFrame } from "./render_sync_types.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { recordingThree } from "./three_stand_in.ts";

/** Everything U1 forbids a style change to do (recorded event patterns). */
const FORBIDDEN: readonly RegExp[] = [
  /^new /,
  /^TSL\./,
  /\.(add|remove|removeFromParent|dispose|setAttribute|clone)\(\)$/,
  /Material\.(colorNode|normalNode|emissiveNode|positionNode|vertexNode|opacityNode|roughnessNode|metalnessNode|mrtNode|outputNode|fragmentNode|needsUpdate|transparent|side|alphaTest|roughness|metalness|fog|vertexColors|depthWrite|depthTest|blending|polygonOffset\w*)$/,
  /\.visible$/,
  /\.(castShadow|receiveShadow)$/,
  /\.(fogNode|backgroundNode|fog|environment)$/,
  /shadow\.mapSize\./,
  /shadowMap\./,
];

function world() {
  const simulation = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const w = simulation.world;
  const roles = ["player", "character", "interactive", "collectible", "hazard"] as const;
  roles.forEach((role, i) => {
    w.spawn({
      transform: { position: { x: i * 2, y: 0.5, z: 0 } },
      mesh: { shape: i % 2 === 0 ? "roundedBox" : "sphere", color: "coral", family: "vinyl" },
      readability: { role },
    });
  });
  w.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    mesh: { shape: "box", size: { x: 20, y: 1, z: 20 }, color: "felt-grass", family: "felt" },
  });
  w.spawn({
    transform: { position: { x: 3, y: 0.5, z: 3 } },
    mesh: { shape: "cylinder", color: "sunflower", family: "ceramic" },
    styleOverride: { outline: "always", rimScale: 1.5 },
  });
  w.spawn({
    transform: { position: { x: 0, y: 2, z: -30 } },
    mesh: { shape: "box", color: "canopy", family: "paper" },
    parallaxLayer: { layer: 3 },
  });
  for (let i = 0; i < 6; i++) {
    w.spawn({
      transform: { position: { x: i * 3, y: 2, z: 1 } },
      light: { kind: i % 3 === 0 ? "spot" : "point", color: "sunflower" },
    });
  }
  return simulation;
}

Deno.test("U1: style sweeps write only uniform values and light/shadow reference properties", () => {
  const simulation = world();
  const w = simulation.world;
  const style: StyleState = w.resource("style");
  const { three, recorder } = recordingThree();
  const quality = qualitySettings("high");
  const scene = new three.Scene();
  const colors = new ColorResolver();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared, { colors });
  const sync = new RenderSync(three, w, scene, new GeometryCache(three), materials, {
    shared: uniforms.shared,
    quality,
  });
  const lighting = new LightingRig(three, w, scene, colors, quality);
  sync.start();
  lighting.start();
  const frame = {
    style,
    uniforms,
    alpha: 1,
    tick: 0,
    origin: vec3.create(),
    aim: vec3.create(),
    cameraYawDeg: 15,
    visibleHalfExtent: 12,
  };
  const render = (alpha: number) => {
    frame.alpha = alpha;
    frame.tick = w.resource("time").tick;
    uniforms.upload(style, alpha);
    uniforms.setTickTime((frame.tick + alpha) / 60);
    materials.applyStyle(uniforms, style);
    sync.hulls.applyStyle(uniforms);
    sync.sync(frame as SyncFrame);
    lighting.update(frame as SyncFrame);
  };
  const tick = () => {
    simulation.step(1);
    sync.snapshot();
    render(0.25);
    render(0.75);
  };
  const hullsBefore = sync.hulls.count;
  for (let i = 0; i < 3; i++) tick();

  recorder.armed = true;
  style.transition("storybook", { durationS: 2 });
  for (let i = 0; i < 130; i++) tick();
  style.transition({ blend: { diorama: 0.5, storybook: 0.5 } }, { durationS: 2 });
  for (let i = 0; i < 130; i++) tick();
  style.transition("storybook", { durationS: 1 });
  for (let i = 0; i < 70; i++) tick();
  style.transition("diorama", { durationS: 2 });
  for (let i = 0; i < 130; i++) tick();
  const layer = style.push({ palette: "storybook/twilight" }, { blendIn: { durationS: 1 } });
  for (let i = 0; i < 70; i++) tick();
  layer.release({ blendOut: { durationS: 1 } });
  for (let i = 0; i < 70; i++) tick();
  style.set("storybook");
  tick();
  recorder.armed = false;

  const violations = recorder.events.filter((event) => FORBIDDEN.some((rule) => rule.test(event)));
  assertEquals([...new Set(violations)], []);
  assertGreater(recorder.events.length, 0, "the sweep wrote uniform values");
  assertEquals(sync.hulls.count, hullsBefore, "hulls are never added or removed by style");
});
