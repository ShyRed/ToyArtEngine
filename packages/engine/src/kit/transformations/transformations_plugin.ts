/**
 * Plugin "kitTransformations" (M16 contract §15): registers the `worldTransformation` document
 * format and the `transformations` Resource, and its System `kitTransformations.play` (tick):
 *
 * - online, follows `WorldTransformationStarted` (the start on the shared server clock);
 * - after a Level change or joining or leaving a Room, once the Game's transformation documents
 *   are loaded and the Flags arrived (online: the first Flag change or two seconds), applies the
 *   final state of every transformation whose Flag is set and that is not running (late join);
 * - applies due stages and emits `transformationStarted` and `transformationFinished`.
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import { WorldTransformationStarted } from "@toyart/net";
import { linkedGame } from "../../game_link.ts";
import type { FlagsResource } from "../flags/flags_resource.ts";
import { createGameAttachment } from "../flags/game_attachment.ts";
import { TransformationFinished, TransformationStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { isOnline } from "../kit_simulates_here.ts";
import { levelLoadOf } from "../level_load.ts";
import { hasResource, optionalResource } from "../npc/npc_world.ts";
import { createGameEffects, type TransformationEffects } from "./transformation_effects.ts";
import { worldTransformationFormat } from "./transformation_format.ts";
import { TransformationPlayer } from "./transformation_player.ts";
import type { WorldTransformations } from "./world_transformations.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §15.2: World Transformation Events. */
    transformations: WorldTransformations;
  }
}

/** Seconds a client waits online for the Flags before settling without them. */
export const TRANSFORMATION_FLAGS_WAIT_S = 2;

/** The kit's player behind the `transformations` Resource of `world`. */
export function transformationPlayerOf(world: World): TransformationPlayer {
  return world.resource("transformations") as TransformationPlayer;
}

/** Effects that reach the Game once it is linked (nothing happens before). */
function lazyGameEffects(world: World): TransformationEffects {
  let effects: TransformationEffects | null = null;
  const get = (): TransformationEffects | null => {
    if (effects !== null) return effects;
    const game = linkedGame(world);
    return game === null ? null : effects = createGameEffects(world, game);
  };
  return {
    style: (spec, durationS) => get()?.style(spec, durationS),
    music: (music) => get()?.music(music),
    sfx: (sound) => get()?.sfx(sound),
    particles: (burst) => get()?.particles(burst),
    signal: (name, on) => get()?.signal(name, on),
    patch: (patch) => get()?.patch(patch),
  };
}

/** Resource "transformations". */
export const TransformationsResourceDefinition = defineResource("transformations", {
  doc:
    "World Transformation Events: play offline, follow WorldTransformationStarted online, late joiners apply the final state (M16 §15.2).",
  create: (world: World): WorldTransformations =>
    new TransformationPlayer({
      online: () => isOnline(world),
      serverNowMs: () => linkedGame(world)?.room.realtime?.clock.serverNow() ?? null,
      load: (id) => {
        const game = linkedGame(world);
        if (game === null) return Promise.reject(new Error("no Game is linked to this World"));
        return game.assets.document(id);
      },
      flags: () => optionalResource<FlagsResource>(world, "flags"),
      effects: lazyGameEffects(world),
    }),
});

/** When the final states are next due (per World). */
interface SettleState {
  pending: boolean;
  /** Ticks waited for the Flags online. */
  waitedTicks: number;
  flagsVersion: number;
  /** The Level load seen last (`levelLoadOf`; a reload of the same Level is a new load). */
  level: unknown;
}

/** Plugin "kitTransformations": World Transformation Events: the transformations Resource and the stage player. */
export function createTransformationsPlugin(_options: ResolvedKitOptions): Plugin {
  const states = new WeakMap<World, SettleState>();
  const stateOf = (world: World): SettleState => {
    let state = states.get(world);
    if (state === undefined) {
      state = { pending: true, waitedTicks: 0, flagsVersion: 0, level: undefined };
      states.set(world, state);
    }
    return state;
  };
  const request = (world: World): void => {
    const state = stateOf(world);
    state.pending = true;
    state.waitedTicks = 0;
    state.flagsVersion = optionalResource<FlagsResource>(world, "flags")?.version ?? 0;
  };
  /** Load errors waiting for the System's log. */
  const failures = new WeakMap<World, unknown[]>();
  const failuresOf = (world: World): unknown[] => {
    let list = failures.get(world);
    if (list === undefined) failures.set(world, list = []);
    return list;
  };
  const attachment = createGameAttachment((game, world) => [
    game.room.onChange(() => request(world)),
    game.actions.onEvent(WorldTransformationStarted, (event) => {
      transformationPlayerOf(world)
        .startOnline(event.id, event.startTimeMs, event.serverTick)
        .catch((error) => failuresOf(world).push(error));
    }),
  ]);
  return definePlugin({
    name: "kitTransformations",
    doc: "World Transformation Events: the transformations Resource and the stage player.",
    events: [TransformationStarted, TransformationFinished],
    resources: [TransformationsResourceDefinition],
    systems: {
      play: defineSystem({
        phase: "tick",
        after: ["physicsWriteback"],
        doc:
          "Plays World Transformation stages and applies final states after a late join (M16 §15.2).",
        run(world, ctx) {
          const game = attachment.ensure(world);
          const player = transformationPlayerOf(world);
          const tickRateHz = 1 / ctx.time.fixedDelta;
          const state = stateOf(world);
          const level = hasResource(world, "level") ? levelLoadOf(world) : null;
          if (level !== state.level) {
            state.level = level;
            player.levelChanged();
            request(world);
          }
          if (state.pending && game !== null) {
            const ids = game.assets.manifest.ids().filter((id) =>
              game.assets.manifest.entry(id)?.type === "worldTransformation"
            );
            const flags = optionalResource<FlagsResource>(world, "flags");
            const flagsReady = !isOnline(world) || flags === null ||
              flags.version !== state.flagsVersion ||
              ++state.waitedTicks >= TRANSFORMATION_FLAGS_WAIT_S * tickRateHz;
            const loaded = player.ready(ids, (error) => failuresOf(world).push(error));
            if (loaded && flagsReady) {
              state.pending = false;
              player.settle(ids);
            }
          }
          const failed = failuresOf(world);
          if (failed.length > 0) {
            for (const error of failed.splice(0)) ctx.log.error(error as never);
          }
          // Allocation-free while nothing plays (PERF-05): the update object is reused.
          const update = player.update(ctx.time.tick, tickRateHz);
          for (let i = 0; i < update.started.length; i++) {
            ctx.events.emit("transformationStarted", update.started[i]);
          }
          for (let i = 0; i < update.finished.length; i++) {
            ctx.events.emit("transformationFinished", { id: update.finished[i] });
          }
        },
      }),
    },
    setup(world) {
      if (hasResource(world, "assets")) {
        const formats = world.resource("assets").formats;
        if (!formats.has(worldTransformationFormat.type)) {
          formats.register(worldTransformationFormat);
        }
      }
      return () => attachment.dispose(world);
    },
  });
}
