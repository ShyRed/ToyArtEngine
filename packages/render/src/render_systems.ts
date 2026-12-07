/**
 * The render Systems of a browser Game (M03 contract §11.1): one per backend step, in schedule
 * order. Each is a no-op until the Plugin's `start()` has created the backend.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import type { RenderBackend } from "./backend/render_backend.ts";

/**
 * The render Systems, reading the running backend (null before start, after stop and while a
 * device loss recovery replaces it, M18 §9). `frameDrawn` runs after each drawn Frame (the first
 * Frame of a recovered backend completes the restore).
 */
export function renderSystems(
  backend: () => RenderBackend | null,
  frameDrawn: () => void = () => {},
) {
  return {
    quality: defineSystem({
      phase: "preRender",
      doc:
        "First preRender System: runs a pending Quality switch (compile, warm-up, swap) and the step-down monitor.",
      run: () => backend()?.quality(),
    }),
    snapshot: defineSystem({
      phase: "postTick",
      after: ["core.hierarchy"],
      // Trailing label: runs after every other postTick System, also unordered Game Systems, so
      // their transform and mesh.offset writes reach this Tick's snapshot.
      labels: ["phaseEnd"],
      doc:
        "Per drawn Entity: previous <- current; current <- transform + mesh.offset; advances the Tick-integrated style phases.",
      run: () => backend()?.snapshot(),
    }),
    style: defineSystem({
      phase: "preRender",
      after: ["render.quality"],
      doc:
        "Uploads the style uniforms interpolated by the Frame alpha (no-op when unchanged): shared toy uniforms, materials, hulls, fog, post and camera numbers.",
      run: () => backend()?.style(),
    }),
    sync: defineSystem({
      phase: "preRender",
      after: ["render.style"],
      doc:
        "Interpolates by alpha, applies mesh.offset and the Floating Origin, writes the Object3Ds, swaps geometry/material on change.",
      run: () => backend()?.sync(),
    }),
    skinning: defineSystem({
      phase: "preRender",
      after: ["render.sync"],
      before: ["render.particles"],
      doc:
        "Samples the glTF clips of every skinned model slot from its animatorPose pose rows (interpolated by alpha, or stepped) into bones and morph weights.",
      run: () => backend()?.skinning(),
    }),
    particles: defineSystem({
      phase: "preRender",
      after: ["render.sync"],
      doc:
        "Reads particleBurst events and steps emitters per elapsed Tick into the particle ring buffers.",
      run: () => backend()?.particles(),
    }),
    camera: defineSystem({
      phase: "preRender",
      after: ["render.sync"],
      doc:
        "Used camera (priority), its Camera Rig (threeQuarter, sideScroller, follow, orbit, free), blends, trauma shake and zoom punch.",
      run: () => backend()?.camera(),
    }),
    lights: defineSystem({
      phase: "preRender",
      after: ["render.camera"],
      doc:
        "Key light relative to the camera yaw, shadow camera on the aim point, nearest local lights.",
      run: () => backend()?.lights(),
    }),
    cull: defineSystem({
      phase: "preRender",
      after: ["render.lights"],
      doc: "Per-layer distance culling (decor 60 m, props 150 m) and the hidden Component.",
      run: () => backend()?.cull(),
    }),
    draw: defineSystem({
      phase: "render",
      doc:
        "Renders the post pipeline of the Quality Preset, then the debug draw pass; updates renderer.stats and frameTimes().",
      run: () => {
        const running = backend();
        if (running === null) return;
        running.draw();
        frameDrawn();
      },
    }),
  };
}
