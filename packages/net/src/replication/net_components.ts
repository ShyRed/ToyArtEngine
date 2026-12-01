/**
 * The replication Components and Resource (M09 contract §10.1, invariant 9): `netEntity` names a
 * replicated Entity on the wire, `netRemote` marks a Remote Copy, and `netTime` carries the
 * estimated server clock into the Tick phases (invariant 7).
 *
 * `netEntity` and `netRemote` are `authored: false, persist: false`: they are never written to a
 * Level, a Prefab, a Save or a World dump.
 *
 * @module
 */

import { type ComponentData, defineComponent, defineResource, field } from "@toyart/core";

/** "netEntity": the Net Id, Owner and reported Prefab of a replicated Entity. */
export const NetEntity = defineComponent("netEntity", {
  doc:
    "A replicated Entity: its per-Room Net Id, its Owner (a Player id, or 0 for the server) and the Prefab reported for it.",
  authored: false,
  persist: false,
  fields: {
    netId: field.integer({ default: 1, min: 1, doc: "The per-Room Net Id." }),
    owner: field.integer({ min: 0, doc: "The Owner's Player id; 0 = the server." }),
    prefab: field.string({
      maxLength: 128,
      doc: 'The Prefab reported for this Entity ("" when none).',
    }),
  },
});

/**
 * "netRemote": on Remote Copies (replicated Entities this client does not own). Version 2 (M10
 * §12.3) adds `restoreKind`: the `rigidBody` kind a bound networked Entity had before it was made
 * kinematic, restored when ownership arrives.
 */
export const NetRemote = defineComponent("netRemote", {
  doc:
    "A Remote Copy of a replicated Entity this client does not own; replication writes its transform. restoreKind keeps the body kind of a bound networked Entity made kinematic.",
  authored: false,
  persist: false,
  version: 2,
  migrations: [{
    from: 1,
    doc: 'Adds restoreKind (default "": the body kind was not changed).',
    migrate: (data) => data,
  }],
  fields: {
    restoreKind: field.string({
      maxLength: 32,
      doc:
        'The rigidBody kind to restore when this client becomes the Owner ("" = not changed by replication).',
    }),
  },
});

/** Value of the `netTime` Resource. Written once per Frame by `net.clock`; read by Tick Systems. */
export interface NetTimeState {
  /** Estimated server Unix ms at the start of this Frame (0 before the first Room). */
  serverNowMs: number;
  /** `serverNowMs − interpolationDelayMs`: the time Remote Copies are shown at. */
  renderTimeMs: number;
  /** True while the realtime client is connected and in a Room. */
  connected: boolean;
}

/** "netTime": the estimated server clock as Tick Systems read it (invariant 7). */
export const NetTime = defineResource("netTime", {
  doc:
    "The estimated server clock for this Frame (serverNowMs, renderTimeMs) and whether the client is connected and in a Room.",
  create: (): NetTimeState => ({ serverNowMs: 0, renderTimeMs: 0, connected: false }),
});

declare module "@toyart/core" {
  interface ComponentTypes {
    netEntity: ComponentData<typeof NetEntity>;
    netRemote: ComponentData<typeof NetRemote>;
  }
  interface ResourceTypes {
    netTime: NetTimeState;
  }
}
