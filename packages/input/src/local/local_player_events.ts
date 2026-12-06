/**
 * Local Player events (M20 contract §4.5): registered by the input Plugin, emitted by the lazy
 * driver in Frame phases. Tick code reads `localPlayers.players` and `joinTick` instead (invariant 5).
 *
 * @module
 */

import { defineEvent, field } from "@toyart/core";
import type {
  LocalPlayerDeviceLostEvent,
  LocalPlayerDeviceRestoredEvent,
  LocalPlayerJoinedEvent,
  LocalPlayerLeftEvent,
} from "./local_player_types.ts";

const slotField = () => field.integer({ min: 0, max: 3, doc: "The Local Player's slot (0–3)." });

/** The payload field for a {@link LocalPlayerDevice} (a tagged union on `kind`). */
const deviceField = () =>
  field.variant("kind", {
    any: {},
    gamepad: { pad: field.integer({ min: 0, doc: "Index in navigator.getGamepads()." }) },
    keyboard: {
      preset: field.optional(
        field.string({ maxLength: 64, doc: "A keyboard-half Binding Preset." }),
      ),
    },
    touch: {},
    none: {},
  }, { default: "any", doc: "The devices the Player reads." });

/** A Local Player joined (Frame phases). */
export const LocalPlayerJoined = defineEvent("localPlayerJoined", {
  doc: "A Local Player joined; its Input latches from its joinTick.",
  fields: { slot: slotField(), device: deviceField() },
});

/** A Local Player left (Frame phases). */
export const LocalPlayerLeft = defineEvent("localPlayerLeft", {
  doc: "A Local Player left; its Input is disposed.",
  fields: { slot: slotField() },
});

/** A Local Player's gamepad disappeared (Frame phases). */
export const LocalPlayerDeviceLost = defineEvent("localPlayerDeviceLost", {
  doc: "A Local Player's gamepad disappeared; its Input is released and neutral.",
  fields: { slot: slotField() },
});

/** A Local Player whose gamepad was lost got a gamepad again (Frame phases). */
export const LocalPlayerDeviceRestored = defineEvent("localPlayerDeviceRestored", {
  doc: "A Local Player whose gamepad was lost reads a gamepad again.",
  fields: { slot: slotField(), device: deviceField() },
});

/** The four Local Player events, in registration order. */
export const LOCAL_PLAYER_EVENTS = [
  LocalPlayerJoined,
  LocalPlayerLeft,
  LocalPlayerDeviceLost,
  LocalPlayerDeviceRestored,
] as const;

declare module "@toyart/core" {
  interface EventTypes {
    localPlayerJoined: LocalPlayerJoinedEvent;
    localPlayerLeft: LocalPlayerLeftEvent;
    localPlayerDeviceLost: LocalPlayerDeviceLostEvent;
    localPlayerDeviceRestored: LocalPlayerDeviceRestoredEvent;
  }
}
