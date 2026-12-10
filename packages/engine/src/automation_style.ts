/**
 * Automation additions of M03 (contract §12.5; `ToyArtAutomation` stays `version: 1`): style,
 * Quality Presets, render info, raw captures, Frame times and screen rectangles. Everything that
 * crosses it is JSON.
 *
 * `renderInfo().effects` reports the post graph the renderer actually built (`renderer.effects`),
 * falling back to the Quality Preset's settings before the backend exists. Headless Games report
 * quality "none", reject `setQuality`/`capturePixels` and throw from `screenRect` with TAE2002,
 * and return `[]` from `frameTimes()`.
 *
 * @module
 */

import { type EntityId, isToyArtError } from "@toyart/core";
import {
  type CaptureOptions,
  type GeneratedContentStats,
  type QualityLevel,
  qualitySettings,
  type Renderer,
  renderErrors,
  type RenderPassReport,
  type ScreenRect,
} from "@toyart/render";
import type { StyleLayerInfo, StyleSpec, StyleTransitionOptions } from "@toyart/style";
import type { AutomationHost } from "./automation.ts";
import { generatedContentStats } from "./generation/generated_content_seam.ts";
import { copyRenderPassReport, noRenderPasses } from "./profiling/render_pass_entries.ts";

/** The M03 automation methods (merged into ToyArtAutomation). */
export interface StyleAutomation {
  style(): {
    readonly version: number;
    readonly layoutVersion: number;
    readonly base: { readonly blend: Readonly<Record<string, number>>; readonly overrides: number };
    readonly layers: readonly StyleLayerInfo[];
    readonly transitioning: boolean;
  };
  /** durationS > 0: style.transition, else style.set. JSON-safe specs only (preset ids and blends). */
  setStyle(spec: StyleSpec, options?: StyleTransitionOptions): void;
  quality(): {
    readonly level: QualityLevel | "none";
    readonly auto: boolean;
    readonly switching: boolean;
  };
  setQuality(level: QualityLevel): Promise<void>;
  renderInfo(): RenderInfo;
  /** Raw capture for QA-04: base64 RGBA8, top row first. QA-04 passes deterministic: true. */
  capturePixels(
    options?: CaptureOptions,
  ): Promise<{ readonly width: number; readonly height: number; readonly rgba: string }>;
  /** renderer.frameTimes(): the last <= 600 Frame durations in ms, oldest first (probe:fps). */
  frameTimes(): number[];
  /** renderer.screenRect for the checklist pixel probes; null when the Entity has no render object. */
  screenRect(
    entity: number,
    size: { readonly width: number; readonly height: number },
  ): ScreenRect | null;
}

/** What `renderInfo()` reports. */
export interface RenderInfo {
  readonly backend: "webgpu" | "webgl2" | "none";
  readonly quality: QualityLevel | "none";
  /** renderer.adapter; with backend and the OS it forms the baseline key (§13.3). */
  readonly adapter: "swiftshader" | "gpu" | "unknown";
  readonly programs: number;
  readonly nodeBuilds: number;
  readonly pipelinesCreated: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly materials: number;
  readonly effects: {
    readonly ao: boolean;
    readonly edgePass: boolean;
    readonly bloom: boolean;
    readonly dof: "lite" | "medium" | "high";
    readonly antialias: "fxaa" | "smaa" | "msaa4";
    readonly outline: "hull";
    readonly hullRoles: readonly string[];
    readonly shadowMapSize: number;
  };
  /**
   * glTF model slots (M04 §12.7): static and skinned models, checker toy blocks of missing Assets,
   * and slots still loading (blob shadow only). All 0 headless and before start().
   */
  readonly models: {
    readonly static: number;
    readonly skinned: number;
    readonly placeholders: number;
    readonly loading: number;
  };
  /** Since M05 (DEV-20): every toy material draws as wireframe (`game.debug.wireframe`); false headless. */
  readonly wireframe: boolean;
  /**
   * Since M11 (§11.7): `renderer.stats.generated` (read through render's `generatedContent`
   * Resource), render's counters of generated content (batches,
   * instances, visibleInstances, staticBatches, pendingJobs, appliedJobs); every count 0 headless
   * and before start().
   */
  readonly generated: GeneratedContentStats;
  /**
   * Since M24 (§4.3): `renderer.stats.passes`, the last worked Frame's draws per render pass and
   * shadow map; their sums equal `drawCalls` and `triangles`. Every pass 0 headless.
   */
  readonly passes: RenderPassReport;
}

/** Hull roles per `qualitySettings().outlineRoles`. */
const HULL_ROLES = {
  limited: ["player", "collectible", "hazard"],
  all: ["character", "player", "interactive", "collectible", "hazard"],
} as const;

/** Runs `fn` as `method` with automation's guard (TAE9003 after stop, errors recorded). */
export type AutomationGuard = <T>(method: string, fn: () => T) => T;

/** Internal: the M03 automation methods for a Game. */
export function createStyleAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): StyleAutomation {
  const { game, renderer, logBook } = host;

  /** The renderer, or TAE2002 for headless Games. */
  const requireRenderer = (method: string): Renderer => {
    if (renderer === undefined) {
      throw renderErrors.rendererUnavailable({
        method: `__toyart.${method}()`,
        reason: "headless",
      });
    }
    return renderer;
  };

  /** A rejected promise that is also recorded in errors(). */
  const reject = (error: unknown): Promise<never> => {
    if (isToyArtError(error)) logBook.recordThrown(error);
    return Promise.reject(error);
  };

  return {
    style: () =>
      guard("style", () => {
        const style = game.style;
        return {
          version: style.version,
          layoutVersion: style.layoutVersion,
          base: structuredClone(style.base),
          layers: style.layers().map((layer) => ({ ...layer })),
          transitioning: style.transitioning,
        };
      }),
    setStyle: (spec, options) =>
      guard("setStyle", () => {
        if ((options?.durationS ?? 0) > 0) game.style.transition(spec, options);
        else game.style.set(spec);
      }),
    quality: () =>
      guard("quality", () => ({
        level: renderer === undefined ? "none" : renderer.quality,
        auto: renderer?.autoQuality ?? false,
        switching: renderer?.qualitySwitching ?? false,
      })),
    setQuality(level) {
      try {
        return guard("setQuality", () => requireRenderer("setQuality")).setQuality(level);
      } catch (error) {
        return reject(error);
      }
    },
    renderInfo: () =>
      guard("renderInfo", () => {
        const level = renderer === undefined ? "none" : renderer.quality;
        const settings = qualitySettings(level === "none" ? "low" : level);
        const stats = renderer?.stats;
        const effects = renderer?.effects ?? null;
        return {
          backend: renderer?.backend ?? "none",
          quality: level,
          adapter: renderer?.adapter ?? "unknown",
          programs: stats?.programs ?? 0,
          nodeBuilds: stats?.nodeBuilds ?? 0,
          pipelinesCreated: stats?.pipelinesCreated ?? 0,
          drawCalls: stats?.drawCalls ?? 0,
          triangles: stats?.triangles ?? 0,
          materials: stats?.materials ?? 0,
          effects: effects !== null ? { ...effects, hullRoles: [...effects.hullRoles] } : {
            ao: settings.ao !== "off",
            edgePass: settings.edgePass,
            bloom: settings.bloomResolution > 0,
            dof: settings.dof,
            antialias: settings.antialias,
            outline: "hull",
            hullRoles: renderer === undefined ? [] : [...HULL_ROLES[settings.outlineRoles]],
            shadowMapSize: settings.shadowMapSize,
          },
          models: modelCounts(renderer),
          wireframe: renderer?.wireframe ?? false,
          generated: { ...generatedContentStats(host.game.world) },
          passes: stats === undefined ? noRenderPasses() : copyRenderPassReport(stats.passes),
        };
      }),
    async capturePixels(options) {
      let target: Renderer;
      try {
        target = guard("capturePixels", () => requireRenderer("capturePixels"));
      } catch (error) {
        return await reject(error);
      }
      try {
        const pixels = await target.capturePixels(options);
        return { width: pixels.width, height: pixels.height, rgba: toBase64(pixels.rgba) };
      } catch (error) {
        return await reject(error);
      }
    },
    frameTimes: () => guard("frameTimes", () => renderer?.frameTimes() ?? []),
    screenRect: (entity, size) =>
      guard("screenRect", () => {
        const target = requireRenderer("screenRect");
        const live = game.world.get(entity as EntityId);
        if (live === undefined) return null;
        return target.screenRect(live, size.width, size.height);
      }),
  };
}

/** Standard base64 of bytes (chunked, so large captures do not overflow the argument list). */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** renderer.models as a JSON copy (zeros headless, before start() and for pre-M04 test doubles). */
function modelCounts(renderer: Renderer | undefined): RenderInfo["models"] {
  const models = renderer?.models;
  return {
    static: models?.static ?? 0,
    skinned: models?.skinned ?? 0,
    placeholders: models?.placeholders ?? 0,
    loading: models?.loading ?? 0,
  };
}
