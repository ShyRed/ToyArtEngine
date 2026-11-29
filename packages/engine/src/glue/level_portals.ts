/**
 * System `engine.levelPortals` (WLD-14, M04 §6.7): postTick, after label `physicsWriteback`, before
 * `engine.feelTriggers`. For each `triggerEntered` whose trigger has an enabled `levelPortal` and
 * whose other Entity has `atSpawnPoint`, it calls `level.request(portal.level || codeLevel,
 * { spawnPoint, transition })` once (queued to the Tick boundary). A second portal in the same Tick
 * and any portal while `level.pending` is set are ignored. A portal with both or neither target set,
 * or naming a code Level that `createGame({ levels })` does not have, logs TAE7302 once per Entity.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  defineSystem,
  type EntityId,
  getLogger,
  type World,
} from "@toyart/core";
import {
  type LevelDefinition,
  type LevelSource,
  type LevelTransition,
  worldErrors,
} from "@toyart/world";

const levelLog = getLogger("level");

const SYSTEM_DOC =
  "Turns triggerEntered on an enabled levelPortal by an atSpawnPoint Entity (the Player) into one level.request per Tick.";

/** The portal data the System reads. */
interface PortalData {
  readonly level: string;
  readonly codeLevel: string;
  readonly spawnPoint: string;
  readonly transition: "cut" | "fade";
  readonly fadeS: number;
}

/**
 * Create engine.levelPortals for one Game; `levels` are the code Levels of `createGame({ levels })`
 * that `levelPortal.codeLevel` may name.
 */
export function createLevelPortalsSystem(
  levels: Readonly<Record<string, LevelDefinition>> = {},
): AnySystemDefinition {
  /** Portal Entities whose bad target was already logged (TAE7302 once per Entity). */
  const reported = new Set<EntityId>();
  return defineSystem({
    phase: "postTick",
    doc: SYSTEM_DOC,
    after: ["physicsWriteback"],
    before: ["engine.feelTriggers"],
    reads: ["triggerEntered"],
    run(world, { events }) {
      const control = world.resource("level");
      let requested = control.pending !== null;
      for (const { trigger, other } of events.read("triggerEntered")) {
        if (requested) return;
        if (trigger === null || other === null) continue;
        const portal = world.get(trigger)?.levelPortal;
        if (portal === undefined || !portal.enabled) continue;
        if (world.get(other)?.atSpawnPoint === undefined) continue;
        const target = portalTarget(portal, levels);
        if (target === null) {
          reportBadTarget(world, trigger, portal, levels, reported);
          continue;
        }
        control.request(target, {
          spawnPoint: portal.spawnPoint,
          transition: transitionOf(portal),
        });
        requested = true;
      }
    },
  });
}

/** The Level a portal sends to, or null when its target is invalid. */
function portalTarget(
  portal: PortalData,
  levels: Readonly<Record<string, LevelDefinition>>,
): LevelSource | null {
  const hasLevel = portal.level !== "";
  const hasCode = portal.codeLevel !== "";
  if (hasLevel === hasCode) return null;
  if (hasLevel) return portal.level;
  return Object.hasOwn(levels, portal.codeLevel) ? levels[portal.codeLevel] : null;
}

/** The request's transition: a fade of `fadeS` per direction, or a cut. */
function transitionOf(portal: PortalData): LevelTransition {
  return portal.transition === "fade" && portal.fadeS > 0
    ? { kind: "fade", durationS: portal.fadeS }
    : { kind: "cut" };
}

/** TAE7302 once per portal Entity. */
function reportBadTarget(
  world: World,
  entity: EntityId,
  portal: PortalData,
  levels: Readonly<Record<string, LevelDefinition>>,
  reported: Set<EntityId>,
): void {
  if (reported.has(entity)) return;
  reported.add(entity);
  const uid = world.get(entity)?.uid?.value;
  const name = uid === undefined ? `Entity ${entity}` : `"${uid}"`;
  const level = portal.level !== "" && portal.codeLevel !== ""
    ? `${portal.level} and ${portal.codeLevel} (levelPortal of ${name} sets both)`
    : portal.level === "" && portal.codeLevel === ""
    ? `(none: levelPortal of ${name} sets neither level nor codeLevel)`
    : `${portal.codeLevel} (codeLevel of the levelPortal of ${name})`;
  levelLog.error(worldErrors.unknownLevel({ level, candidates: Object.keys(levels).sort() }));
}
