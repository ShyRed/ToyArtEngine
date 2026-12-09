/**
 * Style Zones as Style Layers (STY-07, M03 contract §4.5): `style.evaluate` hands this tracker the
 * zone and anchor Entities each Tick; it keeps one layer (kind "zone", priority 100 + the zone's
 * own priority) per zone Entity and writes its weight from the anchor's depth inside the shape.
 *
 * - Anchor: the first `styleAnchor` + `transform` Entity in query order. While zones exist, no
 *   anchor, several anchors or a non-root anchor log TAE4008 once per cause; a non-root anchor
 *   counts as none, and without an anchor every zone weight is 0.
 * - `styleZone.style` names a registered layer or a Style Preset (the whole preset as a layer).
 *   Unknown: TAE4007, warned once per Entity; a layer that sets another `camera.projection` than
 *   the current base: TAE4012, warned once per Entity; either way the zone contributes nothing.
 *   The projection is compared every Tick (one string compare), so after `style.set` changes the
 *   projection an existing zone stops (or resumes) contributing exactly like a new one would.
 * - Despawned zones (or a changed `style`) drop or rebuild their layer.
 *
 * Allocation-free per Tick while the set of zones and their `style` ids stay the same.
 *
 * @module
 */

import { type EntityId, type EntityWith, getLogger, isToyArtError } from "@toyart/core";
import { encodePresetContribution } from "../vector/encode_override.ts";
import { encodeOverride, type StyleContribution } from "../vector/encode_override.ts";
import { expandPaletteOverride } from "../resolve_style.ts";
import { expandMood } from "../moods/expand_mood.ts";
import { styleErrors } from "../style_errors.ts";
import type { StyleRegistry } from "../style_registry.ts";
import type { LayerRecord, StyleStack } from "../layers/style_stack.ts";
import "./style_zone.ts"; // declares the styleZone and styleAnchor Component types
import { measureZone, ZONE_SAMPLE_SIZE, ZONE_WEIGHT } from "./zone_weight.ts";

/** Zone Entities as `style.evaluate` queries them. */
export type ZoneEntity = EntityWith<"styleZone" | "transform">;
/** Anchor Entities as `style.evaluate` queries them. */
export type AnchorEntity = EntityWith<"styleAnchor" | "transform">;

/** Zone layers occupy priorities 100..199. */
const ZONE_BAND = 100;

interface ZoneRecord extends LayerRecord {
  readonly entity: EntityId;
  readonly styleId: string;
  /** The encoded style whatever the projection (null: unknown or invalid style). */
  readonly encoded: StyleContribution | null;
  /** Tick stamp of the last update that saw the Entity. */
  seen: number;
}

const log = getLogger("style");

/** Keeps the zone layers of one StyleState. */
export class ZoneTracker {
  readonly #stack: StyleStack;
  readonly #registry: StyleRegistry;
  readonly #nextUid: () => number;
  readonly #records = new Map<EntityId, ZoneRecord>();
  readonly #anchorWarned = { none: false, several: false, notRoot: false };
  readonly #styleWarned = new Set<EntityId>();
  readonly #projectionWarned = new Set<EntityId>();
  #stamp = 0;
  readonly #sample = new Float64Array(ZONE_SAMPLE_SIZE);

  constructor(stack: StyleStack, registry: StyleRegistry, nextUid: () => number) {
    this.#stack = stack;
    this.#registry = registry;
    this.#nextUid = nextUid;
  }

  /** One Tick: anchor rules, zone layers in sync with the Entities, weights from the anchor. */
  update(zones: readonly ZoneEntity[], anchors: readonly AnchorEntity[]): void {
    const stamp = ++this.#stamp;
    const anchor = zones.length > 0 ? this.#pickAnchor(anchors) : undefined;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      const record = this.#recordFor(zone);
      record.seen = stamp;
      this.#matchProjection(record);
      const priority = ZONE_BAND + zone.styleZone.priority;
      if (record.priority !== priority) {
        record.priority = priority;
        this.#stack.resort(record);
      }
      const sample = this.#sample;
      if (anchor === undefined) sample[ZONE_WEIGHT] = 0;
      else measureZone(sample, zone.styleZone, zone.transform.position, anchor.transform.position);
      if (sample[ZONE_WEIGHT] !== record.weight[0]) {
        record.weight[0] = sample[ZONE_WEIGHT];
        this.#stack.dirty = true;
      }
    }
    if (this.#records.size === zones.length) return;
    const layers = this.#stack.layers;
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.kind !== "zone" || (layer as ZoneRecord).seen === stamp) continue;
      this.#records.delete((layer as ZoneRecord).entity);
      this.#stack.removeLayer(layer);
    }
  }

  #pickAnchor(anchors: readonly AnchorEntity[]): AnchorEntity | undefined {
    if (anchors.length === 0) {
      this.#warnAnchor("none");
      return undefined;
    }
    if (anchors.length > 1) this.#warnAnchor("several");
    const anchor = anchors[0];
    if (anchor.parent !== undefined) {
      this.#warnAnchor("notRoot");
      return undefined;
    }
    return anchor;
  }

  #warnAnchor(cause: "none" | "several" | "notRoot"): void {
    if (this.#anchorWarned[cause]) return;
    this.#anchorWarned[cause] = true;
    log.warn(styleErrors.styleZoneAnchor({ cause }));
  }

  #recordFor(zone: ZoneEntity): ZoneRecord {
    const existing = this.#records.get(zone.id);
    const styleId = zone.styleZone.style;
    if (existing !== undefined && existing.styleId === styleId) return existing;
    if (existing !== undefined) this.#stack.removeLayer(existing);
    const encoded = this.#contributionFor(zone.id, styleId);
    const record: ZoneRecord = {
      uid: this.#nextUid(),
      id: `${styleId}@${zone.id}`,
      kind: "zone",
      priority: ZONE_BAND + zone.styleZone.priority,
      contribution: null,
      encoded,
      weight: new Float64Array(1),
      fade: null,
      fadeFrom: 0,
      fadeTo: 0,
      fadeEvent: null,
      released: false,
      removeWhenFaded: false,
      entity: zone.id,
      styleId,
      seen: 0,
    };
    this.#records.set(zone.id, record);
    this.#stack.insertLayer(record);
    this.#stack.syncCapacity();
    return record;
  }

  /**
   * The zone contributes its encoded style only while that style's projection (if any) is the
   * base's: TAE4012 warned once per Entity otherwise. Marks the stack dirty when that changes.
   */
  #matchProjection(record: ZoneRecord): void {
    const encoded = record.encoded;
    if (encoded === null) return;
    const stack = this.#stack;
    const matches = encoded.projection === undefined || encoded.projection === stack.projection;
    if (!matches && !this.#projectionWarned.has(record.entity)) {
      this.#projectionWarned.add(record.entity);
      log.warn(styleErrors.projectionNotBlendable({
        site: `Style Zone "${record.styleId}"`,
        from: stack.projection,
        to: encoded.projection ?? stack.projection,
      }));
    }
    const contribution = matches ? encoded : null;
    if (record.contribution === contribution) return;
    record.contribution = contribution;
    stack.dirty = true;
  }

  /** The zone's encoded style, or null after warning (unknown id, invalid layer). */
  #contributionFor(entity: EntityId, styleId: string): StyleContribution | null {
    let contribution: StyleContribution;
    try {
      contribution = this.#encode(styleId);
    } catch (error) {
      if (!this.#styleWarned.has(entity)) {
        this.#styleWarned.add(entity);
        log.warn(
          isToyArtError(error, "TAE4003") || isToyArtError(error, "TAE4007")
            ? styleErrors.unknownStyleLayer({ id: styleId, reason: "unknown", candidates: [] })
            : isToyArtError(error)
            ? error
            : String(error),
        );
      }
      return null;
    }
    return contribution;
  }

  /** A registered layer id first, then a Style Preset id. */
  #encode(styleId: string): StyleContribution {
    const stack = this.#stack;
    let layer;
    try {
      layer = this.#registry.layer(styleId);
    } catch (error) {
      if (!isToyArtError(error, "TAE4007")) throw error;
      return encodePresetContribution(expandMood(this.#registry.preset(styleId)), stack.index);
    }
    // M21 §4.2: a zone's Lighting Mood; TAE4016 is warned once per Entity and the zone ignored.
    const expanded = expandMood(expandPaletteOverride(layer, stack.lookup), stack.baseMoodSources);
    return encodeOverride(expanded, stack.baseTemplate, stack.index);
  }
}
