/**
 * Every event of the Gameplay Kit (M16 contract §3.3): definitions only. Each is registered by the
 * feature Plugin that emits it (`interacted` by interaction, `flagChanged` by flags, ...). Events
 * that come from Frame code (Game Action results, server events) are emitted at the start of the
 * next Tick by the kit's drain System, so Tick readers see them deterministically.
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** §4: a Local Player's Character used an interactable. */
export const Interacted = defineEvent("interacted", {
  doc: "A Player Character used the focused interactable (its Action was pressed).",
  fields: {
    entity: field.entity(),
    actor: field.entity(),
    slot: field.integer({ min: 0, max: 3 }),
  },
});

/** §5: a collectible was picked up (optimistic `confirmed: false` online, then `true`). */
export const ItemCollected = defineEvent("itemCollected", {
  doc:
    "A collectible was picked up; online first optimistic (confirmed false), then confirmed by the server.",
  fields: {
    entity: field.entity({ doc: "May be despawned already." }),
    actor: field.entity(),
    item: field.string({ maxLength: 64 }),
    count: field.integer({ min: 1, default: 1 }),
    confirmed: field.boolean(),
  },
});

/** §5: the server refused a pickup. */
export const ItemRejected = defineEvent("itemRejected", {
  doc: "The server refused a pickup; the collectible is shown again.",
  fields: {
    entity: field.entity(),
    actor: field.entity(),
    item: field.string({ maxLength: 64 }),
    code: field.string({ maxLength: 16, doc: "The error code (TAE8966, TAE8967, ...)." }),
  },
});

/** §6: a respawner reached a checkpoint. */
export const CheckpointReached = defineEvent("checkpointReached", {
  doc: "An Entity with respawner reached a checkpoint, which is now its respawn point.",
  fields: { checkpoint: field.entity(), actor: field.entity() },
});

/** §6: an Entity respawned. */
export const Respawned = defineEvent("respawned", {
  doc: "An Entity respawned at its checkpoint (null: the Level spawn point or beside the group).",
  fields: { entity: field.entity(), checkpoint: field.entity() },
});

/** §7: a Signal changed. */
export const SignalChanged = defineEvent("signalChanged", {
  doc: "A Signal of the current Level turned on or off.",
  fields: { name: field.string({ maxLength: 64 }), on: field.boolean() },
});

/** §8: an Entity took damage. */
export const Damaged = defineEvent("damaged", {
  doc: "An Entity with health took damage.",
  fields: {
    target: field.entity(),
    source: field.entity(),
    amount: field.number({ min: 0 }),
    remaining: field.number({ min: 0 }),
    kind: field.string({ maxLength: 32, default: "hit" }),
  },
});

/** §8: an Entity's health reached 0. */
export const Died = defineEvent("died", {
  doc: "An Entity's health reached 0.",
  fields: {
    entity: field.entity(),
    source: field.entity(),
    kind: field.string({ maxLength: 32, default: "hit" }),
  },
});

/** §9: an NPC switched state. */
export const NpcStateChanged = defineEvent("npcStateChanged", {
  doc: "An NPC's npcBrain switched from one state to another.",
  fields: {
    entity: field.entity(),
    from: field.string({ maxLength: 32 }),
    to: field.string({ maxLength: 32 }),
  },
});

/** §11: a Spawner spawned an Entity. */
export const Spawned = defineEvent("spawned", {
  doc: "A Spawner spawned an Entity (the root of its Prefab).",
  fields: { spawner: field.entity(), entity: field.entity(), wave: field.integer({ min: 0 }) },
});

/** §11: a Spawner started a wave. */
export const WaveStarted = defineEvent("waveStarted", {
  doc: "A Spawner spawned the first Entity of a wave.",
  fields: { spawner: field.entity(), wave: field.integer({ min: 0 }) },
});

/** §12: a Player Character stomped an enemy. */
export const Stomped = defineEvent("stomped", {
  doc: "A Player Character landed on a stompable enemy.",
  fields: { enemy: field.entity(), actor: field.entity() },
});

/** §13: a dialogue started for a Local Player. */
export const DialogueStarted = defineEvent("dialogueStarted", {
  doc: "A dialogue started for a Local Player.",
  fields: {
    dialogue: field.string({ maxLength: 96 }),
    speaker: field.entity(),
    slot: field.integer({ min: 0, max: 3 }),
  },
});

/** §13: a dialogue ended. */
export const DialogueEnded = defineEvent("dialogueEnded", {
  doc: "A dialogue ended (at its last node, closed, or refused by the server).",
  fields: {
    dialogue: field.string({ maxLength: 96 }),
    speaker: field.entity(),
    slot: field.integer({ min: 0, max: 3 }),
    node: field.string({ maxLength: 64, doc: "The last node." }),
  },
});

/** §3.4: a Flag changed. */
export const FlagChanged = defineEvent("flagChanged", {
  doc: "A world or player Flag changed (offline at once, online when FlagsChanged arrives).",
  fields: {
    name: field.string({ maxLength: 64 }),
    scope: field.enum(["world", "player"], { default: "world" }),
    value: field.integer(),
  },
});

/** §15: a World Transformation Event started. */
export const TransformationStarted = defineEvent("transformationStarted", {
  doc: "A World Transformation Event started (online: on the server's start Tick).",
  fields: {
    id: field.string({ maxLength: 128 }),
    startedTick: field.integer({ doc: "The Tick it started (the server Tick online)." }),
  },
});

/** §15: a World Transformation Event finished. */
export const TransformationFinished = defineEvent("transformationFinished", {
  doc: "A World Transformation Event played its last stage.",
  fields: { id: field.string({ maxLength: 128 }) },
});

declare module "@toyart/core" {
  interface EventTypes {
    interacted: EventData<typeof Interacted>;
    itemCollected: EventData<typeof ItemCollected>;
    itemRejected: EventData<typeof ItemRejected>;
    checkpointReached: EventData<typeof CheckpointReached>;
    respawned: EventData<typeof Respawned>;
    signalChanged: EventData<typeof SignalChanged>;
    damaged: EventData<typeof Damaged>;
    died: EventData<typeof Died>;
    npcStateChanged: EventData<typeof NpcStateChanged>;
    spawned: EventData<typeof Spawned>;
    waveStarted: EventData<typeof WaveStarted>;
    stomped: EventData<typeof Stomped>;
    dialogueStarted: EventData<typeof DialogueStarted>;
    dialogueEnded: EventData<typeof DialogueEnded>;
    flagChanged: EventData<typeof FlagChanged>;
    transformationStarted: EventData<typeof TransformationStarted>;
    transformationFinished: EventData<typeof TransformationFinished>;
  }
}
