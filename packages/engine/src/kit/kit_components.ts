/**
 * Every Component of the Gameplay Kit (M16 contract §4–§15): definitions only. Each feature Plugin
 * (`src/kit/<feature>/<feature>_plugin.ts`) registers the Components it owns; the Systems that read
 * and write them live with their feature. All of them are plain authored data a Game's own System may
 * drive instead (ADR 0103). The `decal` Component lives in `@toyart/render` (§16).
 *
 * TUNED defaults follow the contract and `KIT_DEFAULTS`.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

// ---- §4 Interactables -------------------------------------------------------------------------

/** "interactable": a thing a Player Character can interact with when near (GPK-01). */
export const Interactable = defineComponent("interactable", {
  doc:
    "A thing a Player Character can interact with: the nearest one in range shows a prompt, and pressing its Action emits interacted.",
  fields: {
    promptKey: field.string({
      default: "engine.kit.prompt.interact",
      maxLength: 128,
      doc: "String Table key of the prompt's verb.",
    }),
    action: field.string({ default: "interact", maxLength: 64, doc: "Input Action to press." }),
    rangeM: field.number({ default: 1.5, min: 0.1, max: 20, unit: "m" }),
    enabled: field.boolean({ default: true }),
    once: field.boolean({ doc: "After one interaction, enabled turns false." }),
    offset: field.vec3({
      default: { x: 0, y: 1.2, z: 0 },
      unit: "m",
      doc: "Prompt anchor offset.",
    }),
  },
});

// ---- §5 Collectibles --------------------------------------------------------------------------

/** "collectible": an item picked up by touch; online validated by the server (GPK-02, GPK-12). */
export const Collectible = defineComponent("collectible", {
  doc:
    "An item a Player Character picks up by touching it (with an optional magnet); online on a networked Entity the server validates the pickup.",
  fields: {
    item: field.string({ maxLength: 64, doc: "Item id (inventory id); required." }),
    count: field.integer({ default: 1, min: 1 }),
    collectRadiusM: field.number({ default: 0.6, min: 0, max: 20, unit: "m" }),
    magnetRadiusM: field.number({ default: 2, min: 0, max: 50, unit: "m", doc: "0 = no magnet." }),
    magnetSpeedMps: field.number({ default: 8, min: 0, max: 100, unit: "m/s" }),
    respawnS: field.number({ default: 0, min: 0, unit: "s", doc: "0 = never respawns." }),
    vfx: field.string({ default: "collectBurst", maxLength: 64, doc: 'Particle Preset; "" none.' }),
    sfx: field.string({ default: "feel.pickup", maxLength: 128, doc: 'Sound Reference; "" none.' }),
    serverConfirmed: field.boolean({
      default: true,
      doc: "Online on a networked Entity, the pickup goes through the PickUp Game Action.",
    }),
  },
});

// ---- §6 Checkpoints and respawn ---------------------------------------------------------------

/** "checkpoint": a sensor that becomes the respawn point of a respawner touching it (GPK-03). */
export const Checkpoint = defineComponent("checkpoint", {
  doc:
    "On a sensor collider: an Entity with respawner that enters it respawns here from now on (when order is not lower than its current checkpoint's).",
  fields: {
    order: field.integer({ default: 0 }),
    respawnOffset: field.vec3({ default: { x: 0, y: 0.5, z: 0 }, unit: "m" }),
    sfx: field.string({ default: "sfx.sparkle", maxLength: 128, doc: 'Sound Reference; "" none.' }),
    vfx: field.string({ default: "sparkle", maxLength: 64 }),
  },
});

/** "respawner": an Entity (usually a Player Character) that respawns at its last checkpoint. */
export const Respawner = defineComponent("respawner", {
  doc:
    "Respawns this Entity at its last reached checkpoint (else the Level spawn point) after falling out or dying.",
  fields: {
    checkpoint: field.entity({ runtime: true, doc: "Runtime: the last reached checkpoint." }),
    onFallOut: field.boolean({ default: true }),
    onDeath: field.boolean({ default: true }),
    restoreHealth: field.boolean({ default: true }),
  },
});

// ---- §7 Signals -------------------------------------------------------------------------------

/** "signalSwitch": drives a Signal from a switch (interacted toggles it). Replicated. */
export const SignalSwitch = defineComponent("signalSwitch", {
  doc:
    "Drives a Signal: on toggles (or holds for momentaryS) when the Entity's interactable is used.",
  fields: {
    signal: field.string({ maxLength: 64 }),
    mode: field.enum(["toggle", "momentary"], { default: "toggle" }),
    on: field.boolean({ doc: "The switch state (replicated)." }),
    momentaryS: field.number({ default: 1, min: 0, unit: "s" }),
  },
});

/** "pressurePlate": a Signal that is on while enough Entities stand on a sensor. */
export const PressurePlate = defineComponent("pressurePlate", {
  doc:
    "On a sensor collider: its Signal is on while at least minCount Entities on layers overlap it.",
  fields: {
    signal: field.string({ maxLength: 64 }),
    minCount: field.integer({ default: 1, min: 1 }),
    layers: field.list(field.string({ maxLength: 32 }), {
      maxLength: 16,
      default: ["player", "npc", "prop"],
    }),
  },
});

/** "signalTimer": delays, pulses or repeats a Signal. */
export const SignalTimer = defineComponent("signalTimer", {
  doc:
    "Turns output on from input after delayS (delay), for periodS (pulse) or every periodS (repeat).",
  fields: {
    input: field.string({ maxLength: 64 }),
    output: field.string({ maxLength: 64 }),
    delayS: field.number({ default: 1, min: 0, unit: "s" }),
    mode: field.enum(["delay", "pulse", "repeat"], { default: "delay" }),
    periodS: field.number({ default: 1, min: 0, unit: "s" }),
  },
});

/** "signalGate": combines Signals with and, or, not or xor. */
export const SignalGate = defineComponent("signalGate", {
  doc: "Combines up to 8 input Signals into its output Signal with and, or, not or xor.",
  fields: {
    inputs: field.list(field.string({ maxLength: 64 }), { maxLength: 8 }),
    op: field.enum(["and", "or", "not", "xor"], { default: "and" }),
    output: field.string({ maxLength: 64 }),
  },
});

/** "signalMover": moves a door or lift between its closed position and closed + offset. */
export const SignalMover = defineComponent("signalMover", {
  doc: "Moves the Entity toward closed + offset while its Signal (xor invert) is on, else back.",
  fields: {
    signal: field.string({ maxLength: 64 }),
    offset: field.vec3({ unit: "m", doc: "Open position relative to the closed one." }),
    speedMps: field.number({ default: 2, min: 0, unit: "m/s" }),
    invert: field.boolean(),
  },
});

// ---- §8 Health ----------------------------------------------------------------------------------

/** "health": hit points with an invulnerability window and knockback scale (GPK-05). Replicated. */
export const Health = defineComponent("health", {
  doc:
    "Hit points: applyDamage lowers current (with an invulnerability window and knockback); at 0 the Entity dies.",
  fields: {
    max: field.number({ default: 3, min: 0.001 }),
    current: field.number({ default: 3, min: 0, doc: "Current hit points (replicated)." }),
    invulnerableS: field.number({ default: 0.8, min: 0, unit: "s" }),
    invulnerableUntilTick: field.tick({ doc: "Runtime: no damage before this Tick." }),
    knockbackScale: field.number({ default: 1, min: 0 }),
    defeatDelayS: field.number({
      default: 0.4,
      min: 0,
      unit: "s",
      doc: "Time between died and the despawn of a non-respawner.",
    }),
  },
});

// ---- §9 NPCs ------------------------------------------------------------------------------------

/** One transition of an npcBrain state. */
const NpcTransition = field.object({
  to: field.string({ maxLength: 32 }),
  when: field.enum(
    ["playerWithin", "playerBeyond", "afterSeconds", "signal", "damaged", "arrived", "flag"],
    { default: "playerWithin" },
  ),
  value: field.number({ doc: "Metres, seconds or the flag value." }),
  name: field.string({ maxLength: 64, doc: "Signal or flag name." }),
});

/** One state of an npcBrain. */
const NpcState = field.object({
  name: field.string({ maxLength: 32 }),
  steer: field.enum(["idle", "wander", "seek", "flee", "arrive", "patrol", "pathTo"], {
    default: "idle",
  }),
  target: field.enum(["nearestPlayer", "home", "point", "entity", "none"], { default: "none" }),
  point: field.vec3({ unit: "m", doc: 'World Position for target "point".' }),
  entity: field.entity({ runtime: false, doc: 'The Entity for target "entity".' }),
  speed: field.number({ default: 0.6, min: 0, max: 1, doc: "Of the controller's max speed." }),
  transitions: field.list(NpcTransition, { maxLength: 8 }),
});

/** "npcBrain": an NPC state machine as data (GPK-06). Its state is replicated. */
export const NpcBrain = defineComponent("npcBrain", {
  doc:
    "An NPC state machine: states with a steering mode and target, and transitions checked in order.",
  fields: {
    initial: field.string({ maxLength: 32 }),
    states: field.list(NpcState, { maxLength: 16 }),
    state: field.string({ maxLength: 32, runtime: true, doc: "Runtime: the current state." }),
    stateEnteredTick: field.tick(),
    home: field.vec3({ unit: "m", runtime: true, doc: "Runtime: the position at spawn." }),
  },
});

/** "pathFollower": how an NPC follows paths from the navMap Resource. */
export const PathFollower = defineComponent("pathFollower", {
  doc: "Follows paths found over the navMap Resource, re-searched every repathS.",
  fields: {
    repathS: field.number({ default: 1, min: 0.05, unit: "s" }),
    arriveRadiusM: field.number({ default: 0.4, min: 0, unit: "m" }),
    maxSearchNodes: field.integer({ default: 4096, min: 1, max: 65536 }),
  },
});

// ---- §11 Spawners -------------------------------------------------------------------------------

/** "spawner": spawns a Prefab at points or in an area, with limits and waves (GPK-13). */
export const Spawner = defineComponent("spawner", {
  doc:
    "Spawns a Prefab at points (round-robin) or in an area, keeping at most maxAlive, up to total, with a respawn delay or waves.",
  fields: {
    prefab: field.assetId("prefab"),
    points: field.list(field.vec3({ unit: "m" }), { maxLength: 16 }),
    area: field.vec3({
      default: { x: 2, y: 0, z: 2 },
      unit: "m",
      doc: "Half extents of the spawn box when points is empty.",
    }),
    maxAlive: field.integer({ default: 3, min: 1 }),
    total: field.integer({ default: 0, min: 0, doc: "0 = unlimited." }),
    respawnS: field.number({ default: 5, min: 0, unit: "s" }),
    startDelayS: field.number({ default: 0, min: 0, unit: "s" }),
    waves: field.list(
      field.object({
        count: field.integer({ default: 1, min: 1 }),
        delayS: field.number({ default: 0, min: 0, unit: "s" }),
      }),
      { maxLength: 16 },
    ),
    enabled: field.boolean({ default: true }),
    signal: field.string({
      maxLength: 64,
      doc:
        '"" or a Signal that must be on to spawn. Gates only offline Spawners; server Spawners ignore it.',
    }),
    seed: field.integer({ default: 0, min: 0, max: 4294967295 }),
  },
});

/** "spawnedBy": runtime link from a spawned root to its Spawner. */
export const SpawnedBy = defineComponent("spawnedBy", {
  doc: "Runtime: the Spawner that spawned this Entity and its spawn index.",
  authored: false,
  fields: {
    spawner: field.entity(),
    index: field.integer({ min: 0 }),
  },
});

// ---- §12 Platformer enemies ---------------------------------------------------------------------

/** "patrol": walks between two points, turning at ledges and walls, optionally chasing (GPK-14). */
export const Patrol = defineComponent("patrol", {
  doc:
    "Walks between home + pointA and home + pointB, turning at ledges and walls, and chases a Player Character within chaseRangeM.",
  fields: {
    pointA: field.vec3({ default: { x: -2, y: 0, z: 0 }, unit: "m" }),
    pointB: field.vec3({ default: { x: 2, y: 0, z: 0 }, unit: "m" }),
    speed: field.number({ default: 0.5, min: 0, max: 1 }),
    turnAtLedges: field.boolean({ default: true }),
    turnAtWalls: field.boolean({ default: true }),
    chaseRangeM: field.number({ default: 0, min: 0, unit: "m", doc: "0 = never chases." }),
    chaseSpeed: field.number({ default: 0.8, min: 0, max: 1 }),
    direction: field.number({ default: 1, min: -1, max: 1, runtime: true, doc: "Runtime: ±1." }),
  },
});

/** "stompable": a Character landing on top bounces and damages this Entity. */
export const Stompable = defineComponent("stompable", {
  doc: "A Player Character falling onto this Entity bounces off and deals damage (a stomp).",
  fields: {
    bounceSpeed: field.number({ default: 9, min: 0, unit: "m/s" }),
    damage: field.number({ default: 99, min: 0 }),
    marginM: field.number({ default: 0.15, min: 0, unit: "m" }),
  },
});

/** "contactDamage": touching this Entity hurts Characters on the listed layers. */
export const ContactDamage = defineComponent("contactDamage", {
  doc: "Touching this Entity damages Characters on layers and knocks them away.",
  fields: {
    amount: field.number({ default: 1, min: 0 }),
    knockbackSpeed: field.number({ default: 6, min: 0, unit: "m/s" }),
    layers: field.list(field.string({ maxLength: 32 }), { maxLength: 16, default: ["player"] }),
  },
});

// ---- §13 Dialogue -------------------------------------------------------------------------------

/** "dialogueSpeaker": an NPC that starts a dialogue when interacted with (GPK-07). */
export const DialogueSpeaker = defineComponent("dialogueSpeaker", {
  doc: "Starts its dialogue for the interacting Local Player (with an interactable on the Entity).",
  fields: {
    dialogue: field.assetId("dialogue", { doc: "Asset ID of a dialogue document (dialogue.*)." }),
    bubbleS: field.number({
      default: 3,
      min: 0,
      unit: "s",
      doc: "Hold time of choice-less lines.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    interactable: ComponentData<typeof Interactable>;
    collectible: ComponentData<typeof Collectible>;
    checkpoint: ComponentData<typeof Checkpoint>;
    respawner: ComponentData<typeof Respawner>;
    signalSwitch: ComponentData<typeof SignalSwitch>;
    pressurePlate: ComponentData<typeof PressurePlate>;
    signalTimer: ComponentData<typeof SignalTimer>;
    signalGate: ComponentData<typeof SignalGate>;
    signalMover: ComponentData<typeof SignalMover>;
    health: ComponentData<typeof Health>;
    npcBrain: ComponentData<typeof NpcBrain>;
    pathFollower: ComponentData<typeof PathFollower>;
    spawner: ComponentData<typeof Spawner>;
    spawnedBy: ComponentData<typeof SpawnedBy>;
    patrol: ComponentData<typeof Patrol>;
    stompable: ComponentData<typeof Stompable>;
    contactDamage: ComponentData<typeof ContactDamage>;
    dialogueSpeaker: ComponentData<typeof DialogueSpeaker>;
  }
}
