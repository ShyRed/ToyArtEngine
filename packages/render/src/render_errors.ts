/**
 * The render error catalog (TAE2xxx). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";
import { QUALITY_LEVELS } from "./quality.ts";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const renderErrorTemplates = {
  noRendererBackend: errorTemplate<{ requested: string; reason: string }>()({
    code: "TAE2001",
    title: "No renderer backend",
    level: "error",
    what: (p) => `Could not create a renderer (requested "${p.requested}"): ${p.reason}.`,
    why: () =>
      'Neither WebGPU nor WebGL2 is available, or the forced backend ("webgpu" never falls back) is unavailable.',
    fix: () =>
      'Use renderer "auto" or ?renderer=webgl2, enable hardware acceleration, or update the browser and GPU drivers.',
  }),
  rendererUnavailable: errorTemplate<{ method: string; reason: "headless" | "notStarted" }>()({
    code: "TAE2002",
    title: "Renderer unavailable",
    level: "error",
    what: (p) =>
      p.reason === "headless"
        ? `${p.method} needs a renderer, but this Game is headless.`
        : `${p.method} needs a renderer, but start() has not finished.`,
    why: () => "Rendering exists only in browser Games, after start() resolves.",
    fix: () => "await game.start() before capturing; headless Games cannot capture.",
  }),
  multipleActiveCameras: errorTemplate<{ cameras: readonly number[]; used: number }>()({
    code: "TAE2003",
    title: "Several active cameras",
    level: "warn",
    what: (p) =>
      `${p.cameras.length} active camera Entities share the top priority (${
        p.cameras.join(", ")
      }); using ${p.used}.`,
    why: () =>
      "Exactly one active camera is used: the highest camera.priority wins, and among active cameras with the same top priority the lowest id.",
    fix: () =>
      "Set camera.active to false on the cameras that should not be used, or give the intended one a higher camera.priority.",
  }),
  noActiveCamera: errorTemplate<{ frame: number }>()({
    code: "TAE2004",
    title: "No active camera",
    level: "warn",
    what: () => "No active camera Entity; rendering from the default pose at the origin.",
    why: () => "render.camera aims the view from the active `camera` Component.",
    fix: () => "Spawn one, for example world.spawn({ camera: { follow: player.id } }).",
  }),
  captureFailed: errorTemplate<{ stage: "render" | "readback" | "encode"; reason: string }>()({
    code: "TAE2005",
    title: "Capture failed",
    level: "error",
    what: (p) => `Capture failed during ${p.stage}: ${p.reason}.`,
    why: () =>
      "The GPU readback or the PNG encoding did not succeed (for example a lost GPU context).",
    fix: () => "Retry after the next Frame and check the browser console for GPU errors.",
  }),
  rendererLost: errorTemplate<{ backend: "webgpu" | "webgl2"; reason: string }>()({
    code: "TAE2006",
    title: "Renderer lost",
    level: "error",
    what: (p) =>
      p.backend === "webgpu"
        ? `The WebGPU device was lost: ${p.reason}.`
        : `The WebGL2 context was lost: ${p.reason}.`,
    why: () =>
      "The browser or driver took the GPU away (driver reset, GPU process crash, a background tab on some mobile browsers); nothing is drawn any more, while the simulation keeps running.",
    fix: () =>
      "Reload the page. If it happens often, try ?renderer=webgl2 or a lower quality; recreating the renderer automatically arrives in a later milestone.",
  }),
  invalidCameraSettings: errorTemplate<{ entity: number; reason: string }>()({
    code: "TAE2007",
    title: "Invalid camera settings",
    level: "warn",
    what: (p) => `Camera ${p.entity}: ${p.reason}; the invalid part is ignored.`,
    why: () =>
      "bounds.min exceeds bounds.max on some axis, or rigSettings.minPitchDeg exceeds rigSettings.maxPitchDeg.",
    fix: () => "Swap or fix the bounds or pitch limits.",
  }),
  qualitySwitchFailed: errorTemplate<{ level: string; previous: string; reason: string }>()({
    code: "TAE2008",
    title: "Quality switch failed",
    level: "error",
    what: (p) => `Switching to Quality Preset "${p.level}" failed: ${p.reason}.`,
    why: (p) => `The new Quality Preset's graphs failed to compile; "${p.previous}" is restored.`,
    fix: () =>
      "Check the console for the shader error; report it with renderInfo(); stay on the previous preset.",
  }),
  unknownQualityPreset: errorTemplate<{ level: string; candidates: readonly string[] }>()({
    code: "TAE2009",
    title: "Unknown Quality Preset",
    level: "error",
    what: (p) => `Quality Preset "${p.level}".`,
    why: (p) => `Quality Presets are a fixed set.${hint(p.candidates)}`,
    fix: () => `Use one of ${QUALITY_LEVELS.map((level) => `"${level}"`).join(", ")}.`,
  }),
  invalidPaperCutout: errorTemplate<{ entity: number; reason: string }>()({
    code: "TAE2010",
    title: "Invalid Paper Cutout",
    level: "warn",
    what: (p) => `Paper Cutout ${p.entity}: ${p.reason}; it renders as a rect of its size.`,
    why: () =>
      "A cutout must be a simple polygon (3..64 points, non-zero area); one renderable per Entity.",
    fix: () => "Fix the points (or use a generated shape); remove mesh from cutout Entities.",
  }),
  particleCapacityExceeded: errorTemplate<{ capacity: number; quality: string }>()({
    code: "TAE2011",
    title: "Particle capacity exceeded",
    level: "warn",
    what: (p) =>
      `More than ${p.capacity} live particles on Quality Preset "${p.quality}"; the oldest were overwritten.`,
    why: () => "The particle ring buffer has a fixed capacity per Quality Preset.",
    fix: () => "Lower rate or count, or accept it (VFX are cosmetic); low has 1024.",
  }),
  unknownParticlePreset: errorTemplate<{ preset: string; candidates: readonly string[] }>()({
    code: "TAE2012",
    title: "Unknown particle preset",
    level: "error",
    what: (p) => `Particle preset "${p.preset}".`,
    why: (p) => `Presets are a fixed table in M03.${hint(p.candidates)}`,
    fix: () => "Use a ParticlePresetName.",
  }),
  unexpectedRecompile: errorTemplate<
    { materialKey: string; entity: number | null; context: string; transition: number | null }
  >()({
    code: "TAE2013",
    title: "Unexpected recompile",
    level: "warn",
    what: (p) =>
      `Render object of material "${p.materialKey}" (Entity ${
        p.entity ?? "none"
      }, ${p.context}) was node-built a second time${
        p.transition === null ? "" : ` during style transition ${p.transition}`
      }.`,
    why: () =>
      "Something changed a cache-keyed property, node slot, geometry attributes, visibility setup, camera type or the light/fog/sky setup at runtime (invariants U1, U3).",
    fix: () => "Drive the value through a uniform, or change it only inside a Quality switch.",
  }),
  qualityStepDown: errorTemplate<{ from: string; to: string; meanFrameMs: number }>()({
    code: "TAE2014",
    title: "Quality step down",
    level: "warn",
    what: (p) =>
      `Mean Frame time ${p.meanFrameMs.toFixed(1)} ms; Quality Preset "${p.from}" -> "${p.to}".`,
    why: () => "The mean Frame time exceeded 20 ms for 3 s on the current Quality Preset.",
    fix: () =>
      'None needed; set renderer.autoQuality = false or quality: "high" to keep the preset.',
  }),
  severalRenderables: errorTemplate<
    { entity: number; drawn: string; components: readonly string[] }
  >()({
    code: "TAE2015",
    title: "Several renderables",
    level: "warn",
    what: (p) => `Entity ${p.entity} has ${p.components.join(", ")}; drawing only \`${p.drawn}\`.`,
    why: () =>
      "An Entity draws one renderable, by precedence model > paperCutout > mesh (TAE2010 keeps its M03 meaning).",
    fix: () => "Keep one of model, paperCutout and mesh on the Entity.",
  }),
  groupCameraRigUnsupported: errorTemplate<{ entity: number; rig: string }>()({
    code: "TAE2016",
    title: "Group Camera rig unsupported",
    level: "warn",
    what: (p) =>
      `Camera ${p.entity} has groupCamera, but its rig is "${p.rig}"; the Group Camera is ignored and camera.follow is used.`,
    why: () =>
      "The Group Camera feeds its framing into the threeQuarter and sideScroller rigs only (M20 §8.1).",
    fix: () =>
      'Set camera.rig to "threeQuarter" or "sideScroller" (or "auto" with a full3d, topDown or sideScroller Perspective), or remove groupCamera.',
  }),
} as const;

/** Typed factories for every render error. */
export const renderErrors = defineErrors(renderErrorTemplates);
