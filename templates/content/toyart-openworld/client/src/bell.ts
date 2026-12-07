/**
 * The meadow bell: an Interactable (a Gameplay Kit Component) whose `E` prompt rings it, and the
 * first ring brings spring, a World Transformation Event (`content/transformations/
 * spring.transformation.json`): the style blends to storybook, the music's sparkle layer joins in
 * and confetti flies.
 *
 * - Offline the client decides: the kit's `transformations` Resource plays it here.
 * - In a Room the server decides: ringing calls the Game Action `RingBell`; its Rule Handler
 *   (`Server/Rules/RingBellHandler.cs`) checks the reach and starts the transformation for every
 *   Player in the same Tick. It sets the world Flag `springArrived`, so Players who join later see
 *   spring at once.
 *
 * - Component `bell`: which transformation the bell starts (on the bell Prefab, next to
 *   `interactable`).
 * - System `ringBells`: an `interacted` with a bell rings it.
 *
 * @module
 */

import {
  type AssetId,
  type ComponentData,
  defineComponent,
  defineSystem,
  field,
  GameActionError,
  type World,
} from "@toyart/engine";
import { isBuilding } from "./building.ts";
import { RingBell } from "./generated/game_protocol.g.ts";
import { joinedRoom, warnFailed } from "./online.ts";

/** A bell that starts a World Transformation Event when rung. */
export const Bell = defineComponent("bell", {
  doc:
    "A bell that starts a World Transformation Event when a Player rings it (put it next to interactable).",
  fields: {
    transformation: field.string({
      default: "transformation.spring",
      maxLength: 128,
      doc: "Asset ID of the worldTransformation document the first ring plays.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    bell: ComponentData<typeof Bell>;
  }
}

/** postTick: the Player interacting with a bell rings it (not in Build Mode, where `E` places). */
export const ringBells = defineSystem({
  doc:
    "An interacted with a bell rings it: offline play its transformation; in a Room ask the server (RingBell).",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["interacted"],
  run(world, { events }) {
    for (const interaction of events.read("interacted")) {
      if (interaction.entity === null) continue;
      const bell = world.get(interaction.entity)?.bell;
      if (bell === undefined || isBuilding(world.resource("building"))) continue;
      ring(world, bell.transformation);
    }
  },
});

/** Rings once: through the server in a Room, else by playing the transformation here. */
function ring(world: World, transformation: string): void {
  world.resource("audio").play("sfx.plink", { spatial: false });
  const online = joinedRoom(world);
  if (online !== null) {
    online.actions.call(RingBell, {}).catch((error) => {
      warnFailed(world, "Ringing the bell failed", error);
      // A refusal (too far away) also shows its String Table text to the Player.
      if (error instanceof GameActionError) {
        world.resource("ui").toasts.show({ text: online.actions.localize(error), kind: "warning" });
      }
    });
    return;
  }
  const transformations = world.resource("transformations");
  if (transformations.applied(transformation)) return; // spring is here already
  transformations.play(transformation as AssetId)
    .catch((error) => warnFailed(world, "Playing the transformation failed", error));
}
