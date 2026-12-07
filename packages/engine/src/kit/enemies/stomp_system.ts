/**
 * Systems `kitEnemies.stomp` and `kitEnemies.contact` (M16 contract §12; postTick after
 * `physicsWriteback`, where this Tick's positions are final, contact after stomp).
 *
 * - **Stomp** runs where the _Player Character_ is simulated: a Character (with `playerInput`)
 *   touching a `stompable` enemy whose feet are at or above the enemy's top minus `marginM`, while
 *   falling (`velocity.y` < 0) or standing on the enemy, bounces (`velocity.y = bounceSpeed`),
 *   damages the enemy (`kind: "stomp"`, sent to its Owner when remote) and emits `stomped`.
 * - **Contact damage** runs where the _enemy_ is simulated: a Character on one of `layers` touching
 *   it (its controller's layer, or the capsule collider's on a Remote Copy of another Player's
 *   Character) that did not stomp it this Tick takes `amount` (`kind: "contact"`, sent to its Owner when
 *   remote) with a knockback away from the enemy at `knockbackSpeed` plus a small lift.
 *
 * "Touching" compares upright boxes from simulation state ({@link bodyExtents}), so it works
 * without trigger colliders. Allocation-free in steady state (PERF-05).
 *
 * @module
 */

import { defineSystem, type EntityId, type EntityWith, type Vec3, type World } from "@toyart/core";
import { applyImpulse } from "@toyart/physics";
import { applyDamage } from "../combat/apply_damage.ts";
import { playKitHaptic, playKitVfx } from "../combat/kit_feedback.ts";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { bodyExtents, createBodyExtents, touching } from "./body_extents.ts";
import { enemiesRuntimeOf, recordStomp, stompedThisTick } from "./enemies_state.ts";
import { scratchVec3 } from "../combat/scratch_vec3.ts";

/** Upward share of a contact knockback (× knockbackSpeed), so the Character pops off the enemy. */
export const CONTACT_LIFT = 0.5;

type Character = EntityWith<"characterController" | "characterState" | "transform">;

const actorBox = createBodyExtents();
const enemyBox = createBodyExtents();
const impulse: Vec3 = scratchVec3();
const knockback: Vec3 = scratchVec3();
const stompHit: { amount: number; kind: string; source: EntityId | null } = {
  amount: 0,
  kind: "stomp",
  source: null,
};
const contactHit: { amount: number; kind: string; source: EntityId | null; knockback: Vec3 } = {
  amount: 0,
  kind: "contact",
  source: null,
  knockback,
};

/** System `kitEnemies.stomp`. */
export const stompSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  queries: {
    enemies: { with: ["stompable", "transform"] },
    players: { with: ["playerInput", "characterController", "characterState", "transform"] },
  },
  doc: "A Player Character landing on a stompable enemy bounces, damages it and emits stomped.",
  run(world, ctx) {
    const enemies = ctx.queries.enemies.entities;
    if (enemies.length === 0) return;
    const players = ctx.queries.players.entities;
    const runtime = enemiesRuntimeOf(world);
    const tick = world.resource("time").tick;
    for (let p = 0; p < players.length; p++) {
      const actor = players[p];
      if (!kitSimulatesHere(world, actor.id)) continue;
      bodyExtents(actor, actorBox);
      for (let e = 0; e < enemies.length; e++) {
        const enemy = enemies[e];
        if (enemy.id === actor.id || enemy.hidden !== undefined) continue;
        if (enemy.health !== undefined && enemy.health.current <= 0) continue;
        bodyExtents(enemy, enemyBox);
        if (!touching(actorBox, enemyBox)) continue;
        const state = actor.characterState;
        const landing = state.velocity.y < 0 || state.ground === enemy.id;
        const feet = actorBox.y - actorBox.halfHeight;
        const top = enemyBox.y + enemyBox.halfHeight;
        if (!landing || feet < top - enemy.stompable.marginM) continue;
        bounce(world, actor, enemy.stompable.bounceSpeed);
        recordStomp(runtime, tick, enemy.id, actor.id);
        stompHit.amount = enemy.stompable.damage;
        stompHit.source = actor.id;
        applyDamage(world, enemy.id, stompHit);
        world.events.emit("stomped", { enemy: enemy.id, actor: actor.id });
        playKitVfx(world, "hitStars", enemy.transform.position);
        playKitHaptic(world, actor.id, "thud");
        break; // one stomp per Character and Tick
      }
    }
  },
});

/** Sets the Character's vertical speed to `speed` (it leaves the ground at once). */
function bounce(world: World, actor: Character, speed: number): void {
  impulse.x = 0;
  impulse.y = (speed - actor.characterState.velocity.y) * actor.characterController.mass;
  impulse.z = 0;
  applyImpulse(world, actor.id, impulse);
}

/** System `kitEnemies.contact`. */
export const contactSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback", "kitEnemies.stomp"],
  queries: {
    enemies: { with: ["contactDamage", "transform"] },
    // Not `characterController`: a default Remote Copy of another Player's Character loses it
    // (DEFAULT_REMOTE_STRIP) and keeps `characterState` and a capsule `collider` with its layer.
    characters: { with: ["characterState", "transform"] },
  },
  doc:
    "Touching an enemy with contactDamage damages Characters on its layers and knocks them away.",
  run(world, ctx) {
    const enemies = ctx.queries.enemies.entities;
    if (enemies.length === 0) return;
    const characters = ctx.queries.characters.entities;
    const runtime = enemiesRuntimeOf(world);
    const tick = world.resource("time").tick;
    for (let e = 0; e < enemies.length; e++) {
      const enemy = enemies[e];
      if (enemy.hidden !== undefined || !kitSimulatesHere(world, enemy.id)) continue;
      if (enemy.health !== undefined && enemy.health.current <= 0) continue;
      const contact = enemy.contactDamage;
      bodyExtents(enemy, enemyBox);
      for (let c = 0; c < characters.length; c++) {
        const character = characters[c];
        if (character.id === enemy.id) continue;
        const layer = character.characterController?.layer ?? character.collider?.layer;
        if (layer === undefined || !contact.layers.includes(layer)) continue;
        bodyExtents(character, actorBox);
        if (!touching(enemyBox, actorBox)) continue;
        if (stompedThisTick(runtime, tick, enemy.id, character.id)) continue;
        awayFrom(enemyBox.x, enemyBox.z, actorBox.x, actorBox.z, contact.knockbackSpeed);
        contactHit.amount = contact.amount;
        contactHit.source = enemy.id;
        applyDamage(world, character.id, contactHit);
      }
    }
  },
});

/** Writes the horizontal direction from (fromX, fromZ) to (toX, toZ) × speed, plus the lift. */
function awayFrom(fromX: number, fromZ: number, toX: number, toZ: number, speed: number): void {
  let dx = toX - fromX;
  let dz = toZ - fromZ;
  const length = Math.sqrt(dx * dx + dz * dz);
  if (length < 1e-6) {
    dx = 1; // straight on top: push along +X
    dz = 0;
  } else {
    dx /= length;
    dz /= length;
  }
  knockback.x = dx * speed;
  knockback.y = speed * CONTACT_LIFT;
  knockback.z = dz * speed;
}
