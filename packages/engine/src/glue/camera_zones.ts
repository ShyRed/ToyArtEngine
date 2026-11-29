/**
 * Camera Zones (REN-06; M02 contract §10.2): the `cameraZone` Component on a sensor collider and
 * System `engine.cameraZones` (postTick, after `physicsWriteback`), which counts Player Characters
 * (`playerInput` Entities) inside each zone from `triggerEntered`/`triggerExited` (synthesized exits
 * included) and keeps the zone's camera `active` while the count is above 0.
 *
 * The System remembers which Player Characters it counted per zone, so a Player Character despawned
 * inside a zone (whose synthesized exit names an Entity that no longer exists) still leaves it. That
 * memory is per Game: every engine Plugin creates its own System with
 * {@link createCameraZonesSystem}.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  type ComponentData,
  defineComponent,
  defineSystem,
  type EntityId,
  field,
  type World,
} from "@toyart/core";

/** On a sensor collider: activates `camera` while a Player Character is inside. */
export const CameraZone = defineComponent("cameraZone", {
  doc:
    "On a sensor collider: activates `camera` while a Player Character is inside (give that camera a higher priority).",
  fields: {
    camera: field.entity(),
    occupants: field.integer({ min: 0, runtime: true, doc: "Runtime: Player Characters inside." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    cameraZone: ComponentData<typeof CameraZone>;
  }
}

const SYSTEM_DOC =
  "Counts Player Characters inside each Camera Zone from trigger events; the zone's camera is active while the count is above 0.";

/**
 * Create engine.cameraZones for one Game: Player Characters entering and leaving Camera Zones switch
 * the zone's camera.
 */
export function createCameraZonesSystem(): AnySystemDefinition {
  /** Player Characters counted inside each zone (zone Entity -> Player Character Entities). */
  const inside = new Map<EntityId, Set<EntityId>>();
  return defineSystem({
    phase: "postTick",
    after: ["physicsWriteback"],
    reads: ["triggerEntered", "triggerExited"],
    doc: SYSTEM_DOC,
    run(world, { events }) {
      for (const { trigger, other } of events.read("triggerEntered")) {
        if (trigger === null || other === null) continue;
        const zone = world.get(trigger)?.cameraZone;
        if (zone === undefined || world.get(other)?.playerInput === undefined) continue;
        let players = inside.get(trigger);
        if (players === undefined) {
          players = new Set();
          inside.set(trigger, players);
        }
        if (players.has(other)) continue;
        players.add(other);
        zone.occupants = players.size;
        if (players.size === 1) setCameraActive(world, zone.camera, true);
      }
      for (const { trigger, other } of events.read("triggerExited")) {
        if (trigger === null || other === null) continue;
        const players = inside.get(trigger);
        if (players === undefined || !players.delete(other)) continue;
        if (players.size === 0) inside.delete(trigger);
        const zone = world.get(trigger)?.cameraZone;
        if (zone === undefined) continue; // the zone itself was despawned
        zone.occupants = players.size;
        if (players.size === 0) setCameraActive(world, zone.camera, false);
      }
    },
  });
}

/** Set `camera.active` of the zone's camera Entity, if it still exists. */
function setCameraActive(world: World, camera: EntityId | null, active: boolean): void {
  if (camera === null) return;
  const data = world.get(camera)?.camera;
  if (data !== undefined && data.active !== active) data.active = active;
}
