/**
 * The style layer stack and its per-Tick evaluation (M03 contract §4.3, §4.4, §4.8):
 *
 * ```text
 * base    = Preset Blend + static overrides           (style_base.ts)
 * base    = lerp(fromBase, toBase, ease(t))            while a transition runs
 * v       = base
 * for layer in layers sorted by (priority, creation):  zones, pushed layers, accessibility
 *   v     = apply(v, layer, layer.weight)              (apply_contribution.ts)
 * current = v; previous = last Tick's current
 * ```
 *
 * Allocation-free per Tick once warm (U11): fades are Tick counters, layers stay sorted on insert,
 * removal shifts in place. When nothing is timed and nothing changed, `evaluate` only copies the
 * vectors. More than {@link MAX_ACTIVE_LAYERS} layers: TAE4011 (warn once), the lowest-priority
 * ones are skipped.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { mergeStyleOverrides, type PaletteLookup } from "../resolve_style.ts";
import { styleErrors } from "../style_errors.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import { blendWeight, clampWeights, lerpVectors } from "../vector/blend_vectors.ts";
import { decodeStyle } from "../vector/decode_style.ts";
import {
  copyDensePalette,
  createDensePalette,
  lerpDensePalettes,
  MISSING_OKLAB,
  PaletteSlotIndex,
  resizeDensePalette,
} from "../vector/palette_vector.ts";
import { STYLE_LAYOUT } from "../vector/style_layout.ts";
import { applyContribution, RefResolver, type StyleFrame } from "./apply_contribution.ts";
import type { StyleBase } from "./style_base.ts";
import type { TickClock } from "./tick_fade.ts";
import {
  type BaseTransition,
  insertSorted,
  type LayerRecord,
  MAX_ACTIVE_LAYERS,
  removeInPlace,
  resortInPlace,
  type StyleFinish,
} from "./layer_records.ts";

export type { BaseTransition, LayerKind, LayerRecord, StyleFinish } from "./layer_records.ts";
export { MAX_ACTIVE_LAYERS } from "./layer_records.ts";

const log = getLogger("style");

/** The evaluated style of one StyleState. */
export class StyleStack {
  readonly index: PaletteSlotIndex = new PaletteSlotIndex();
  readonly resolver: RefResolver = new RefResolver(this.index);
  readonly lookup: PaletteLookup;
  base!: StyleBase;
  transition: BaseTransition | null = null;
  /** Sorted by (priority, uid), bottom to top. */
  readonly layers: LayerRecord[] = [];
  readonly current: StyleFrame;
  readonly previousVector: Float64Array = new Float64Array(STYLE_LAYOUT.size);
  previousPalette: Float64Array = new Float64Array(0);
  /** Finished transitions and fades of the last evaluate (reused). */
  readonly finishes: StyleFinish[] = [];
  /** 0 until the first setBase. */
  version = 0;
  layoutVersion = 1;
  /** Set when something changed outside a timed fade; the next evaluate recomposes. */
  dirty = false;
  #baseNow: StyleFrame;
  #previousRefs: string[];
  #signature = 0;
  #freshSlotsFrom = 0;
  #limitWarned = false;
  /** The transition ease as a BlendWeight holder (no boxed double per Tick). */
  readonly #transitionWeight = blendWeight(0);
  readonly #missingLogged = new Set<string>();

  constructor(lookup: PaletteLookup) {
    this.lookup = lookup;
    const refs = STYLE_LAYOUT.colorRefs.map(() => "#FFFFFF");
    this.current = {
      vector: new Float64Array(STYLE_LAYOUT.size),
      palette: createDensePalette(0),
      refs,
    };
    this.#baseNow = {
      vector: new Float64Array(STYLE_LAYOUT.size),
      palette: createDensePalette(0),
      refs: refs.slice(),
    };
    this.#previousRefs = refs.slice();
  }

  /** The base as last composed (a running transition's in-between value, else the base). */
  get baseFrame(): Readonly<StyleFrame> {
    return this.transition === null ? this.base : this.#baseNow;
  }

  /** Projection of the base (a transition's target shares it). */
  get projection(): string {
    return this.base.projection;
  }

  /** Discrete source of the base right now (a transition switches it at ease >= 0.5). */
  get baseTemplate(): Readonly<StylePreset> {
    const transition = this.transition;
    if (transition === null) return this.base.template;
    return transition.fade.eased[0] >= 0.5 ? transition.to.template : transition.from.template;
  }

  /** The presets a `mood` layer takes its Lighting Mood from (switches with {@link baseTemplate}). */
  get baseMoodSources(): readonly Readonly<StylePreset>[] {
    const transition = this.transition;
    if (transition === null) return this.base.moodSources;
    return transition.fade.eased[0] >= 0.5
      ? transition.to.moodSources
      : transition.from.moodSources;
  }

  /** Replaces the base at once (style.set): previous = current, version bumps. */
  setBase(base: StyleBase): void {
    if (this.transition !== null) this.transition.done = true;
    this.transition = null;
    this.base = base;
    this.syncCapacity();
    this.compose();
    this.previousVector.set(this.current.vector);
    this.previousPalette.set(this.current.palette.values);
    this.#freshSlotsFrom = this.index.size;
    this.#rememberDiscrete();
    this.version++;
    this.dirty = false;
  }

  /** Adds a layer at its (priority, uid) position. */
  insertLayer(record: LayerRecord): void {
    insertSorted(this.layers, record);
    this.dirty = true;
  }

  /** Removes a layer (in place, allocation-free). */
  removeLayer(record: LayerRecord): void {
    removeInPlace(this.layers, record);
    this.dirty = true;
  }

  /** Moves a layer after its priority changed (in place). */
  resort(record: LayerRecord): void {
    resortInPlace(this.layers, record);
    this.dirty = true;
  }

  /** Grows every Palette Vector array after new slot names appeared (layoutVersion bumps). */
  syncCapacity(): void {
    const capacity = this.index.size;
    if (this.current.palette.defined.length === capacity) return;
    const before = this.current.palette.defined.length;
    this.#freshSlotsFrom = Math.min(this.#freshSlotsFrom, before);
    this.current.palette = resizeDensePalette(this.current.palette, capacity);
    this.#baseNow.palette = resizeDensePalette(this.#baseNow.palette, capacity);
    this.base.palette = resizeDensePalette(this.base.palette, capacity);
    if (this.transition !== null) {
      this.transition.from.palette = resizeDensePalette(this.transition.from.palette, capacity);
      this.transition.to.palette = resizeDensePalette(this.transition.to.palette, capacity);
    }
    const previous = new Float64Array(capacity * 3);
    previous.set(
      this.previousPalette.subarray(0, Math.min(this.previousPalette.length, capacity * 3)),
    );
    this.previousPalette = previous;
    if (before > 0) this.layoutVersion++;
    this.dirty = true;
  }

  /** Copies current -> previous (first step of every style.evaluate). */
  beginTick(): void {
    this.finishes.length = 0;
    this.previousVector.set(this.current.vector);
    this.previousPalette.set(this.current.palette.values);
  }

  /** Advances the transition and fades by one Tick and recomposes when anything changed. */
  advance(time: TickClock): void {
    let changed = this.dirty;
    let instant = false;
    const transition = this.transition;
    if (transition !== null) {
      changed = true;
      transition.fade.advance(time);
      const eased = transition.fade.eased[0];
      transition.progress[0] = eased < 0 ? 0 : eased > 1 ? 1 : eased;
      if (transition.fade.done) {
        // durationS 0 behaves like set (§4.4): both vectors take the new style, no Frame smear.
        instant = transition.fade.ticks === 0;
        this.base = transition.to;
        this.transition = null;
        transition.done = true;
        this.finishes.push({ id: transition.id, kind: "transition", layer: "" });
      }
    }
    for (let i = 0; i < this.layers.length; i++) {
      const record = this.layers[i];
      const fade = record.fade;
      if (fade === null) continue;
      changed = true;
      fade.advance(time);
      const weight = record.fadeFrom + (record.fadeTo - record.fadeFrom) * fade.eased[0];
      record.weight[0] = weight < 0 ? 0 : weight > 1 ? 1 : weight;
      if (!fade.done) continue;
      record.fade = null;
      if (record.fadeEvent !== null) {
        this.finishes.push({ id: record.uid, kind: record.fadeEvent, layer: record.id });
      }
      if (record.removeWhenFaded) {
        this.removeLayer(record);
        i--;
      }
    }
    if (!changed) return;
    this.compose();
    this.dirty = false;
    if (instant) {
      this.previousVector.set(this.current.vector);
      this.previousPalette.set(this.current.palette.values);
    }
    const fresh = this.#freshSlotsFrom * 3;
    if (fresh < this.previousPalette.length) {
      this.previousPalette.set(this.current.palette.values.subarray(fresh), fresh);
    }
    this.#freshSlotsFrom = this.index.size;
    if (this.#discreteOrValuesChanged()) this.version++;
  }

  /** True while a transition or a layer fade runs. */
  get timed(): boolean {
    if (this.transition !== null) return true;
    for (let i = 0; i < this.layers.length; i++) if (this.layers[i].fade !== null) return true;
    return false;
  }

  /** The layers evaluated this Tick start at this index (TAE4011 skips the lowest). */
  get firstActiveLayer(): number {
    return Math.max(0, this.layers.length - MAX_ACTIVE_LAYERS);
  }

  /** The materialized StylePreset of the current state (allocates; called once per version). */
  materialize(): StylePreset {
    const overrides: StyleOverride[] = [];
    for (let i = this.firstActiveLayer; i < this.layers.length; i++) {
      const record = this.layers[i];
      if (record.contribution !== null && record.weight[0] >= 0.5) {
        overrides.push(record.contribution.override as StyleOverride);
      }
    }
    const template = mergeStyleOverrides(this.baseTemplate as StylePreset, overrides, this.lookup);
    return decodeStyle(
      this.current.vector,
      template as StylePreset,
      this.current.palette,
      this.index.names,
    );
  }

  /** Evaluates the stack into `current` (§4.3). */
  compose(): void {
    const transition = this.transition;
    let source: StyleFrame = this.base;
    let token = this.base.token;
    if (transition !== null) {
      const eased = transition.fade.eased[0];
      const baseNow = this.#baseNow;
      const t = this.#transitionWeight;
      t[0] = eased;
      lerpVectors(baseNow.vector, transition.from.vector, transition.to.vector, t);
      clampWeights(baseNow.vector);
      lerpDensePalettes(baseNow.palette, transition.from.palette, transition.to.palette, t);
      const refs = eased >= 0.5 ? transition.to.refs : transition.from.refs;
      for (let i = 0; i < refs.length; i++) baseNow.refs[i] = refs[i];
      source = baseNow;
      token = eased >= 0.5 ? transition.to.token : transition.from.token;
    }
    const current = this.current;
    current.vector.set(source.vector);
    copyDensePalette(current.palette, source.palette);
    for (let i = 0; i < source.refs.length; i++) current.refs[i] = source.refs[i];
    const first = this.firstActiveLayer;
    if (first > 0 && !this.#limitWarned) {
      this.#limitWarned = true;
      log.warn(
        styleErrors.styleLayerLimit({ count: this.layers.length, limit: MAX_ACTIVE_LAYERS }),
      );
    }
    let signature = token;
    for (let i = first; i < this.layers.length; i++) {
      const record = this.layers[i];
      if (record.contribution === null || !(record.weight[0] > 0)) continue;
      applyContribution(current, record.contribution, record.weight, this.resolver);
      // Masked to 30 bits so the signature stays a small integer (no boxing).
      if (record.weight[0] >= 0.5) signature = (Math.imul(signature, 31) + record.uid) & 0x3fffffff;
    }
    this.#signature = signature;
    this.#fillMissingSlots();
  }

  /** Slots no contributor defines: MISSING_COLOR, TAE4002 logged once per slot name (debug). */
  #fillMissingSlots(): void {
    const { values, defined } = this.current.palette;
    for (let slot = 0; slot < defined.length; slot++) {
      if (defined[slot] === 1) continue;
      values[slot * 3] = MISSING_OKLAB[0];
      values[slot * 3 + 1] = MISSING_OKLAB[1];
      values[slot * 3 + 2] = MISSING_OKLAB[2];
      const name = this.index.names[slot];
      if (this.#missingLogged.has(name)) continue;
      this.#missingLogged.add(name);
      // Debug level: switching the base routinely drops slots no content uses (implementation
      // note, contract §4.1.1); render warns when content references such a slot.
      const error = styleErrors.unknownPaletteSlot({
        slot: name,
        preset: "(style stack)",
        candidates: [],
      });
      log.debug(error.message, { code: error.code, slot: name });
    }
  }

  #lastSignature = 0;

  #rememberDiscrete(): void {
    this.#lastSignature = this.#signature;
    for (let i = 0; i < this.current.refs.length; i++) this.#previousRefs[i] = this.current.refs[i];
  }

  /** Compares current with previous (vector, palette, references, discrete signature). */
  #discreteOrValuesChanged(): boolean {
    let changed = this.#signature !== this.#lastSignature;
    const refs = this.current.refs;
    for (let i = 0; !changed && i < refs.length; i++) changed = refs[i] !== this.#previousRefs[i];
    const vector = this.current.vector;
    for (let i = 0; !changed && i < vector.length; i++) {
      changed = vector[i] !== this.previousVector[i];
    }
    const palette = this.current.palette.values;
    for (let i = 0; !changed && i < palette.length; i++) {
      changed = palette[i] !== this.previousPalette[i];
    }
    this.#rememberDiscrete();
    return changed;
  }
}
