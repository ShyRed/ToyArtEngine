/**
 * The `style` Resource (M01 shape kept, M03 contract §4.8): the resolved style as a Style Preset
 * and as a Style Vector, plus the API Games use to change it.
 *
 * `set` replaces the base at once; `transition` and `push` start at the next `style.evaluate`
 * (Tick-aligned, U4). The layer stack itself lives in `layers/style_stack.ts`, Style Zones in
 * `zones/zone_tracker.ts`. Every call validates before it changes anything: a failure leaves the
 * state exactly as it was.
 *
 * @module
 */

import type { EaseName } from "@toyart/core";
import { deepFreeze } from "./deep_freeze.ts";
import { expandPaletteOverride } from "./resolve_style.ts";
import { expandMood } from "./moods/expand_mood.ts";
import { styleErrors } from "./style_errors.ts";
import type { StyleOverride, StylePreset } from "./style_preset.ts";
import type { StyleRegistry } from "./style_registry.ts";
import type { StyleSpec } from "./style_spec.ts";
import {
  type BaseContext,
  buildStyleBase,
  registryLookup,
  withIndexRollback,
} from "./layers/style_base.ts";
import {
  checkLayerWeight,
  checkTransitionOptions,
  DEFAULT_STYLE_EASE,
  DEFAULT_TRANSITION_S,
} from "./layers/transition_options.ts";
import { type LayerRecord, type StyleFinish, StyleStack } from "./layers/style_stack.ts";
import { type TickClock, TickFade } from "./layers/tick_fade.ts";
import { startTransition } from "./layers/style_transition.ts";
import { encodeOverride } from "./vector/encode_override.ts";
import type { PaletteVectorView } from "./vector/palette_vector.ts";
import { type AnchorEntity, type ZoneEntity, ZoneTracker } from "./zones/zone_tracker.ts";

export type { StyleFinish } from "./layers/style_stack.ts";

/** Resource "style". */
export interface StyleState {
  /** M01. The resolved style as a StylePreset. Frozen; materialized lazily at most once per version
   *  (allocates when the style changed). Engine hot paths read `vector` instead (U2, U11). */
  readonly preset: Readonly<StylePreset>;
  /** M01. Incremented in every style.evaluate that changed the vector or a discrete field, and by set. */
  readonly version: number;
  /** Incremented when the Palette Vector's slot index map changes (a new slot name appeared). */
  readonly layoutVersion: number;
  /** This Tick's resolved Style Vector (STYLE_LAYOUT). Never write. */
  readonly vector: Readonly<Float64Array>;
  /** Last Tick's vector; render lerps previous -> vector by the Frame alpha. */
  readonly previousVector: Readonly<Float64Array>;
  /** This Tick's and last Tick's Palette Slot colors (OKLab), next to the Style Vector. Never write. */
  readonly paletteVector: PaletteVectorView;
  /** The current base: normalized blend weights by preset id, plus the number of static overrides. */
  readonly base: { readonly blend: Readonly<Record<string, number>>; readonly overrides: number };
  /** True while a transition or a layer fade is running. */
  readonly transitioning: boolean;
  /** Draw Style Zones with debug draw (style.debugDraw). Default false. */
  debugZones: boolean;

  /** M01, widened: replace the base at once (validated; a failure changes nothing). previous = current. */
  set(spec: StyleSpec, overrides?: readonly StyleOverride[]): void;
  /** Blend the base to `spec` over time (§4.4). */
  transition(spec: StyleSpec, options?: StyleTransitionOptions): StyleTransition;
  /** Add a Style Layer: an override object or a registered layer id (§4.3). */
  push(layer: StyleOverride | string, options?: StyleLayerOptions): StyleLayer;
  /** Every active layer, bottom to top. Allocates; not for per-Frame use. */
  layers(): readonly StyleLayerInfo[];
  /** The World's registry (shipped + Game presets, palettes, named layers). */
  readonly registry: StyleRegistry;
}

/**
 * Options of {@link StyleState.transition} and of layer fades (`blendIn`, `setWeight`,
 * `blendOut`). An omitted options object means a 2 s transition but an instant layer fade; an
 * options object without `durationS` means 2 s in both places.
 */
export interface StyleTransitionOptions {
  /** Seconds, >= 0, default 2; converted to round(durationS / fixedDelta) Ticks. */
  readonly durationS?: number;
  /** Any core EaseName (§2.1), default "easeInOutSine". */
  readonly ease?: EaseName;
}

/** A running (or finished) base transition. */
export interface StyleTransition {
  /** Unique per StyleState; the `id` of its `styleTransitionFinished` event. */
  readonly id: number;
  /** 0..1 eased progress; 1 when done. */
  readonly progress: number;
  /** True once it finished, was cancelled or was replaced by a newer transition. */
  readonly done: boolean;
  /**
   * Stops here: the current in-between style becomes the base (no jump back or forward) and no
   * finish event is emitted. Does nothing once done.
   */
  cancel(): void;
}

/** Options of {@link StyleState.push}. */
export interface StyleLayerOptions {
  /** Default: the registered id, else "layer-<n>". Must be unique among active layers (TAE4007). */
  readonly id?: string;
  /** Target weight 0..1, default 1. */
  readonly weight?: number;
  /** Default 200; zones use 100..199, accessibility layers 1000. */
  readonly priority?: number;
  /** Fade in from 0 (omitted: instant, at the next style.evaluate; given: `durationS` default 2). */
  readonly blendIn?: StyleTransitionOptions;
}

/** A pushed Style Layer. */
export interface StyleLayer {
  /** The layer id (`layers()`, events); free for a new push once this layer is released. */
  readonly id: string;
  /** The current weight 0..1 (moves while a fade runs; the target is what setWeight gave). */
  readonly weight: number;
  /** True after {@link release}; the layer may still be fading out. */
  readonly released: boolean;
  /**
   * Fades to `weight` (0..1): instant without options, else over `durationS` (default 2).
   * Ignored after release. TAE4009 for a bad weight or options, TAE4012 when the layer sets a
   * projection the current base does not have.
   */
  setWeight(weight: number, options?: StyleTransitionOptions): void;
  /**
   * Fade out and remove (omitted `blendOut`: instant; given: `durationS` default 2); emits
   * styleTransitionFinished kind "layerOut". The id can be pushed again at once.
   */
  release(options?: { readonly blendOut?: StyleTransitionOptions }): void;
}

/** One active layer as `layers()` reports it. */
export interface StyleLayerInfo {
  readonly id: string;
  readonly kind: "layer" | "zone" | "accessibility";
  readonly weight: number;
  readonly priority: number;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    style: StyleState;
  }
}

/** Internal surface `style.evaluate` drives (not part of the public Resource type). */
export interface StyleStateInternal extends StyleState {
  /**
   * One Tick (U4; `time` is the Tick's `ctx.time`): previous = current, zone weights from the anchor, transitions and fades advance
   * by one Tick, the stack is evaluated. Returns the finished transitions and fades (reused array).
   */
  evaluate(
    time: TickClock,
    zones: readonly ZoneEntity[],
    anchors: readonly AnchorEntity[],
  ): readonly StyleFinish[];
}

/**
 * Seconds of a layer fade: instant without an options object (blendIn, setWeight and blendOut
 * default to instant), else `durationS` with the same default as transitions (2 s).
 */
function fadeSeconds(options: StyleTransitionOptions | undefined): number {
  return options === undefined ? 0 : options.durationS ?? DEFAULT_TRANSITION_S;
}

/** Priority of pushed layers, and of the built-in accessibility layer (§4.8, §11.7). */
const LAYER_PRIORITY = 200;
const ACCESSIBILITY_PRIORITY = 1000;
/** Built-in layers pushed by id into the accessibility band (M03 §11.7, M18 §13.2). */
const ACCESSIBILITY_LAYERS: ReadonlySet<string> = new Set([
  "reduceMotion",
  "colorVision.protanopia",
  "colorVision.deuteranopia",
  "colorVision.tritanopia",
]);

/**
 * A new `StyleState` for `spec` plus `overrides` (validated now: TAE4001/4003/4005/4006/4012
 * throw). `version` starts at 1, so a consumer that starts from 0 refreshes on its first Frame.
 */
export function createStyleState(
  spec: StyleSpec,
  overrides: readonly StyleOverride[],
  registry: StyleRegistry,
): StyleStateInternal {
  const stack = new StyleStack(registryLookup(registry));
  const context: BaseContext = { registry, index: stack.index, resolver: stack.resolver };
  stack.base = withIndexRollback(stack.index, () => buildStyleBase(spec, overrides, context));
  stack.setBase(stack.base);
  let nextUid = 1;
  let nextLayerNumber = 1;
  const transitionIds = { next: 1 };
  const zones = new ZoneTracker(stack, registry, () => nextUid++);
  let materialized: Readonly<StylePreset> | null = null;
  let materializedVersion = -1;
  let summary = { token: -1, value: { blend: {}, overrides: 0 } as StyleState["base"] };

  function checkProjection(site: string, projection: string | undefined): void {
    if (projection !== undefined && projection !== stack.projection) {
      throw styleErrors.projectionNotBlendable({ site, from: stack.projection, to: projection });
    }
  }

  const paletteVector: PaletteVectorView = {
    get values() {
      return stack.current.palette.values;
    },
    get previous() {
      return stack.previousPalette;
    },
    indexOf: (slot) => stack.index.indexOf(slot),
    get slotCount() {
      return stack.index.size;
    },
  };

  function push(layer: StyleOverride | string, options: StyleLayerOptions = {}): StyleLayer {
    const weight = options.weight ?? 1;
    checkLayerWeight(weight);
    if (options.blendIn !== undefined) checkTransitionOptions(options.blendIn);
    const override = typeof layer === "string" ? registry.layer(layer) : layer; // TAE4007
    const id = options.id ??
      (typeof layer === "string" ? layer : `layer-${nextLayerNumber++}`);
    // A released layer still fading out keeps its own uid: the id is free again at once.
    if (stack.layers.some((record) => record.id === id && !record.released)) {
      throw styleErrors.unknownStyleLayer({ id, reason: "duplicate", candidates: [] });
    }
    const contribution = withIndexRollback(stack.index, () => {
      // M21 §4.2: a layer's Lighting Mood (TAE4016 when no base preset defines it).
      const expanded = expandMood(
        expandPaletteOverride(override, stack.lookup),
        stack.baseMoodSources,
      );
      const encoded = encodeOverride(expanded, stack.baseTemplate, stack.index);
      checkProjection(`push("${id}")`, encoded.projection);
      return encoded;
    });
    const priority = options.priority ??
      (typeof layer === "string" && ACCESSIBILITY_LAYERS.has(layer)
        ? ACCESSIBILITY_PRIORITY
        : LAYER_PRIORITY);
    const blendIn = options.blendIn;
    const record: LayerRecord = {
      uid: nextUid++,
      id,
      kind: priority >= ACCESSIBILITY_PRIORITY ? "accessibility" : "layer",
      priority,
      contribution,
      weight: new Float64Array(1),
      fade: new TickFade(fadeSeconds(blendIn), blendIn?.ease ?? DEFAULT_STYLE_EASE),
      fadeFrom: 0,
      fadeTo: weight,
      fadeEvent: blendIn === undefined ? null : "layerIn",
      released: false,
      removeWhenFaded: false,
    };
    stack.syncCapacity();
    stack.insertLayer(record);
    return layerHandle(record);
  }

  function layerHandle(record: LayerRecord): StyleLayer {
    return {
      id: record.id,
      get weight() {
        return record.weight[0];
      },
      get released() {
        return record.released;
      },
      setWeight(weight, options) {
        checkLayerWeight(weight);
        if (options !== undefined) checkTransitionOptions(options);
        checkProjection(`setWeight("${record.id}")`, record.contribution?.projection);
        if (record.released) return;
        startFade(record, weight, options, null);
      },
      release(options) {
        if (options?.blendOut !== undefined) checkTransitionOptions(options.blendOut);
        if (record.released) return;
        record.released = true;
        record.removeWhenFaded = true;
        startFade(record, 0, options?.blendOut, "layerOut");
      },
    };
  }

  function startFade(
    record: LayerRecord,
    target: number,
    options: StyleTransitionOptions | undefined,
    event: LayerRecord["fadeEvent"],
  ): void {
    record.fade = new TickFade(fadeSeconds(options), options?.ease ?? DEFAULT_STYLE_EASE);
    record.fadeFrom = record.weight[0];
    record.fadeTo = target;
    record.fadeEvent = event;
    stack.dirty = true;
  }

  return {
    get preset() {
      if (materialized === null || materializedVersion !== stack.version) {
        materialized = deepFreeze(stack.materialize());
        materializedVersion = stack.version;
      }
      return materialized;
    },
    get version() {
      return stack.version;
    },
    get layoutVersion() {
      return stack.layoutVersion;
    },
    vector: stack.current.vector,
    previousVector: stack.previousVector,
    paletteVector,
    get base() {
      if (summary.token !== stack.base.token) {
        const { blend, overrides, token } = stack.base;
        summary = { token, value: { blend, overrides } };
      }
      return summary.value;
    },
    get transitioning() {
      return stack.timed;
    },
    debugZones: false,
    registry,
    set(nextSpec, nextOverrides = []) {
      const base = withIndexRollback(
        stack.index,
        () => buildStyleBase(nextSpec, nextOverrides, context),
      );
      stack.setBase(base);
    },
    transition(nextSpec, options) {
      checkTransitionOptions(options);
      return startTransition(stack, context, nextSpec, options, transitionIds);
    },
    push,
    layers() {
      return stack.layers.slice(stack.firstActiveLayer).map((record) => ({
        id: record.id,
        kind: record.kind,
        weight: record.weight[0],
        priority: record.priority,
      }));
    },
    evaluate(time, zoneEntities, anchorEntities) {
      stack.beginTick();
      zones.update(zoneEntities, anchorEntities);
      stack.advance(time);
      return stack.finishes;
    },
  };
}
