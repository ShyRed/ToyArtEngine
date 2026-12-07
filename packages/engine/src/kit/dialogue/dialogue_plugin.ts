/**
 * Plugin "kitDialogue" (M16 contract §13): registers the `dialogue` document format, and its
 * System `kitDialogue.run` (preTick) emits the queued `dialogueStarted`/`dialogueEnded` events,
 * starts the dialogue of a `dialogueSpeaker` on `interacted` (for that slot; a slot with an open
 * dialogue ignores it) and drives the Tick-timed lines and the slot's `interact`/`menuConfirm`.
 *
 * @module
 */

import {
  defineSystem,
  type EntityId,
  type EventReader,
  type Logger,
  type Plugin,
  type World,
} from "@toyart/core";
import { definePlugin } from "@toyart/core";
import { DialogueSpeaker } from "../kit_components.ts";
import { DialogueEnded, DialogueStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { addOptInStringsTo } from "../../opt_in_strings.ts";
import { hasResource } from "../npc/npc_world.ts";
import { dialogueFormat } from "./dialogue_format.ts";
import { dialogueStoreOf, startDialogue } from "./dialogue_runtime.ts";

/**
 * Starts a speaker's dialogue and logs a failure. Kept out of the System's run, so its closure
 * does not make every run allocate a context (PERF-05).
 */
function startSpeakerDialogue(
  world: World,
  dialogue: string,
  speaker: EntityId,
  slot: number,
  log: Logger,
): void {
  startDialogue(world, dialogue as never, { speaker, slot }).catch((error) => log.error(error));
}

/** Plugin "kitDialogue": Dialogue: speakers, speech bubbles, the choice Screen and ChooseDialogue online. */
export function createDialoguePlugin(_options: ResolvedKitOptions): Plugin {
  const interactedReaders = new WeakMap<World, EventReader<"interacted"> | null>();
  const readerOf = (world: World): EventReader<"interacted"> | null => {
    if (!interactedReaders.has(world)) {
      const registered = world.registry.events().some((event) => event.name === "interacted");
      interactedReaders.set(world, registered ? world.events.reader("interacted") : null);
    }
    return interactedReaders.get(world)!;
  };
  return definePlugin({
    name: "kitDialogue",
    doc: "Dialogue: speakers, speech bubbles, the choice Screen and ChooseDialogue online.",
    components: [DialogueSpeaker],
    events: [DialogueStarted, DialogueEnded],
    systems: {
      run: defineSystem({
        phase: "preTick",
        doc:
          "Starts dialogues of speakers on interacted, times choice-less lines and emits the dialogue events (M16 §13.2).",
        run(world, ctx) {
          const store = dialogueStoreOf(world);
          const reader = readerOf(world);
          const tick = ctx.time.tick;
          if (reader !== null) {
            const interacted = reader.read();
            for (let i = 0; i < interacted.length; i++) {
              const event = interacted[i];
              if (event.entity === null) continue;
              const speaker = world.get(event.entity)?.dialogueSpeaker;
              if (speaker === undefined || speaker.dialogue === "") continue;
              if (store.sessions.has(event.slot)) continue;
              // The press that closed this slot's dialogue (last Tick or this one) also emitted
              // interacted: it must not start the dialogue again.
              const ended = store.endedTick.get(event.slot);
              if (ended !== undefined && tick - ended <= 1) continue;
              startSpeakerDialogue(world, speaker.dialogue, event.entity, event.slot, ctx.log);
            }
          }
          // Idle (no dialogue open, nothing queued): no work and no allocation (PERF-05).
          if (store.open.size === 0 && store.events.length === 0) return;
          const players = hasResource(world, "localPlayers")
            ? world.resource("localPlayers")
            : null;
          for (const session of [...store.open.values()]) {
            const input = players?.input(session.slot) ?? null;
            const pressed = input !== null &&
              (input.pressed("interact") || input.pressed("menuConfirm"));
            session.tick(pressed);
          }
          if (store.events.length === 0) return;
          const events = store.events.splice(0);
          for (const event of events) {
            if (event.kind === "dialogueStarted") {
              ctx.events.emit("dialogueStarted", {
                dialogue: event.dialogue,
                speaker: event.speaker as never,
                slot: event.slot,
              });
            } else {
              ctx.events.emit("dialogueEnded", {
                dialogue: event.dialogue,
                speaker: event.speaker as never,
                slot: event.slot,
                node: event.node,
              });
            }
          }
        },
      }),
    },
    setup(world) {
      addOptInStringsTo(world); // the dialogue Screen's title (engine.kit.dialogue)
      if (!hasResource(world, "assets")) return;
      const formats = world.resource("assets").formats;
      if (!formats.has(dialogueFormat.type)) formats.register(dialogueFormat);
    },
  });
}
