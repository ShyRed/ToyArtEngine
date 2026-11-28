/**
 * The render error catalog (TAE2xxx). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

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
} as const;

/** Typed factories for every render error. */
export const renderErrors = defineErrors(renderErrorTemplates);
