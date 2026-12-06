/**
 * The garden gate: a hedge gap closed by a gate that opens with the key. It is built from Gameplay
 * Kit pieces plus one small rule of the Game's own:
 *
 * - `interactable` (kit): the "Open gate" prompt when the Player stands next to it.
 * - `signalMover` (kit): sinks the gate into the ground while its Signal is on.
 * - `gardenGate` (this file): which item opens it and which world Flag remembers that it is open.
 *
 * Opening is the Game's rule, so it is a Game Action: `OpenGate` (`../../protocol/schema.ts`), whose
 * Rule Handler (`Server/Rules/OpenGateHandler.cs`) checks the key in the Player's inventory and sets
 * the world Flag `gateOpen`. The Flag reaches every Player (the kit's `flags` Resource, synced by
 * `FlagsChanged`), and {@link gateFromFlag} turns it into the gate's Signal on every client.
 * Offline the client applies the same rule itself: the key from the kit's local item tally, the
 * Flag through `flags.set`.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineSystem,
  field,
  GameActionError,
  type LocalPlayerSlot,
  type ToastOptions,
  type World,
} from "@toyart/engine";
import { OpenGate } from "./generated/game_protocol.g.ts";
import { joinedActions } from "./online.ts";

/** A gate that opens with an item; put it on an Entity with `interactable` and `signalMover`. */
export const GardenGate = defineComponent("gardenGate", {
  doc:
    "A gate that opens with an item: interacting with it calls OpenGate (offline: checks the item locally); the world Flag keeps it open and drives the signalMover's Signal.",
  fields: {
    item: field.string({ default: "key", maxLength: 64, doc: "Item id that opens the gate." }),
    flag: field.string({
      default: "gateOpen",
      maxLength: 64,
      doc: "World Flag that is 1 once the gate is open (the server's OpenGate sets it).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    gardenGate: ComponentData<typeof GardenGate>;
  }
}

/** True once the gate's world Flag is set. */
export function gateIsOpen(world: World, gate: { readonly flag: string }): boolean {
  return world.resource("flags").get(gate.flag) !== 0;
}

/**
 * tick: every gate's Signal follows its world Flag, and an open gate stops offering its prompt.
 * Runs on every client, so each one moves its own (non-networked) gate.
 */
export const gateFromFlag = defineSystem({
  doc: "Sets each gate's Signal from its world Flag and disables the prompt of an open gate.",
  run(world) {
    const signals = world.resource("signals");
    for (const entity of world.query({ with: ["gardenGate", "signalMover"] }).entities) {
      const open = gateIsOpen(world, entity.gardenGate);
      signals.set(entity.signalMover.signal, open);
      if (entity.interactable !== undefined) entity.interactable.enabled = !open;
    }
  },
});

/** postTick: interacting with a closed gate tries to open it (OpenGate online, the local rule offline). */
export const openGates = defineSystem({
  doc: "Interacting with a closed gate opens it when the Player has its item (OpenGate in a Room).",
  phase: "postTick",
  after: ["kitInteraction.focus"],
  reads: ["interacted"],
  run(world, { events }) {
    for (const used of events.read("interacted")) {
      const gate = used.entity === null ? undefined : world.get(used.entity)?.gardenGate;
      if (gate === undefined || gateIsOpen(world, gate)) continue;
      const actions = joinedActions(world);
      if (actions !== null) {
        const player = used.slot as LocalPlayerSlot;
        actions.call(OpenGate, {}, { player }).catch((error) => {
          // A refusal (needKey) carries its String Table key; anything else is a generic failure.
          const text = error instanceof GameActionError ? actions.localize(error) : null;
          toast(world, text === null ? { key: "game.errors.gateFailed" } : { text });
        });
      } else if (world.resource("kitItems").count(gate.item) > 0) {
        world.resource("flags").set(gate.flag, 1);
      } else {
        toast(world, { key: "game.errors.needKey" });
      }
    }
  },
});

/** Shows a warning toast on the page (headless Games have no document and skip it). */
function toast(world: World, options: Pick<ToastOptions, "key" | "text">): void {
  const ui = world.resource("ui");
  if (ui.document !== null) ui.toasts.show({ ...options, kind: "warning" });
}
