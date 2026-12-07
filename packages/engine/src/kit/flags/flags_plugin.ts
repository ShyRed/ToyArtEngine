/**
 * Plugin "kitFlags" (M16 contract §3.4): the `flags` Resource (always installed by createKitPlugin).
 *
 * Offline the Resource is local. Once the Game handle exists, the Plugin listens to the built-in
 * `FlagsChanged` event (`game.actions.onEvent`) and to `game.room`: joining a Room starts the
 * online mirror, leaving it restores the offline values. Changes reach Tick code as `flagChanged`
 * events: at once when written inside a Tick phase, else at the start of the next Tick
 * (`kitFlags.drain`, preTick).
 *
 * One shared Plugin object per program (its Resources are created per World), so every feature that
 * needs it may list it in its own `plugins` and the registry keeps one copy.
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import { FlagsChanged } from "@toyart/net";
import { FlagChanged } from "../kit_events.ts";
import { createGameAttachment, inTickPhase } from "./game_attachment.ts";
import { createFlags, type FlagsControl, type FlagsResource } from "./flags_resource.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §3.4: world and player Flags (local offline, the server's online). */
    flags: FlagsResource;
  }
}

/** The kit's control side of the `flags` Resource of `world`. */
export function flagsControlOf(world: World): FlagsControl {
  return world.resource("flags") as FlagsControl;
}

/** Resource "flags". */
export const FlagsResourceDefinition = defineResource("flags", {
  doc:
    "World and player Flags (int32): set locally offline, mirrored from the server's FlagsChanged online (M16 §3.4).",
  create: (world: World): FlagsResource =>
    createFlags((change) => {
      if (!inTickPhase(world)) return false;
      world.events.emit("flagChanged", change);
      return true;
    }),
});

/** Subscribes the Flags of a World to the Room and the FlagsChanged event. */
const attachment = createGameAttachment((game, world) => {
  const flags = flagsControlOf(world);
  const sync = (): void => {
    if (game.room.info !== null) flags.enterOnline();
    else flags.leaveOnline();
  };
  sync();
  return [
    game.room.onChange(sync),
    game.actions.onEvent(FlagsChanged, (event) => {
      flags.applyServer(event.scope, event.full, event.flags);
    }),
  ];
});

/** Emits queued Flag changes as `flagChanged` at the start of the Tick. */
const drain = defineSystem({
  phase: "preTick",
  doc: "Links the Flags to the Room once, then emits queued Flag changes as flagChanged events.",
  run(world, ctx) {
    attachment.ensure(world);
    const changes = flagsControlOf(world).drainChanges();
    for (let i = 0; i < changes.length; i++) ctx.events.emit("flagChanged", changes[i]);
  },
});

let shared: Plugin | null = null;

/** Plugin "kitFlags": the flags Resource (always installed by createKitPlugin). The same object on every call. */
export function createFlagsPlugin(): Plugin {
  shared ??= definePlugin({
    name: "kitFlags",
    doc: "The flags Resource (always installed by createKitPlugin).",
    events: [FlagChanged],
    resources: [FlagsResourceDefinition],
    systems: { drain },
    setup: (world) => () => attachment.dispose(world),
  });
  return shared;
}
