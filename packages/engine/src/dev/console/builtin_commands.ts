/**
 * The built-in Console Commands (DEV-13, M05 contract §15.1): `help`, `spawn`, `teleport`,
 * `setStyle`, `quality`, `timeScale`, `pause`, `resume`, `step`, `level`, `physicsDebug`,
 * `wireframe`, `locale`, `bind`, `resetBindings`, `toast`.
 *
 * This module has **no top-level side effects**: everything happens inside
 * {@link registerBuiltinCommands}, which is called only behind the literal dev gate of §15.2, so a
 * plain production build drops the whole module (`check:bundle` looks for the `teleport` doc).
 *
 * @module
 */

import { type Entity, type EntityId, type Vec3, type World } from "@toyart/core";
import { type BindingTarget, parseBindingString } from "@toyart/input";
import { teleport } from "@toyart/physics";
import type { StylePresetId } from "@toyart/style";
import { spawnPrefab } from "@toyart/world";
import { engineErrors } from "../../engine_errors.ts";
import type { BrowserGame, GameBase } from "../../game.ts";
// Type-only: the `playerInput` Component type (no runtime import, no side effect).
import type {} from "../../player_input.ts";
import { type ConsoleCommand, type ConsoleCommands, consoleUsage } from "./console_commands.ts";

/** The Player Character: the live Entity with `playerInput` and the lowest id, or undefined. */
function playerCharacter(world: World): Entity | undefined {
  let found: Entity | undefined;
  for (const entity of world.entities) {
    if (entity.playerInput !== undefined && (found === undefined || entity.id < found.id)) {
      found = entity;
    }
  }
  return found;
}

/** Two metres in front of the Player Character (its rotation applied to -Z, kept horizontal). */
function inFrontOfPlayer(world: World): Vec3 {
  const transform = playerCharacter(world)?.transform;
  if (transform === undefined) return { x: 0, y: 0, z: 0 };
  const { x, y, z, w } = transform.rotation;
  let forwardX = -2 * (x * z + w * y);
  let forwardZ = -(1 - 2 * (x * x + y * y));
  const length = Math.hypot(forwardX, forwardZ);
  if (length < 1e-6) {
    forwardX = 0;
    forwardZ = -1;
  } else {
    forwardX /= length;
    forwardZ /= length;
  }
  const at = transform.position;
  return { x: at.x + 2 * forwardX, y: at.y, z: at.z + 2 * forwardZ };
}

const QUALITIES = ["auto", "low", "medium", "high"] as const;

/** Rounds for printing. */
const n = (value: number) => Number(value.toFixed(3));

/**
 * Registers the built-in commands on `commands`; returns a function that unregisters them all.
 * Call it only behind the literal dev gate (§15.2).
 */
export function registerBuiltinCommands(commands: ConsoleCommands): () => void {
  const invalid = (command: ConsoleCommand) =>
    engineErrors.invalidConsoleArguments({ name: command.name, usage: consoleUsage(command) });
  const isBrowser = (game: GameBase): game is BrowserGame =>
    (game as { kind?: string }).kind === "browser";

  const builtins: ConsoleCommand[] = [
    {
      name: "help",
      doc: "Lists the Console Commands, or explains one.",
      args: [{ name: "command", kind: "string", doc: "A command name.", optional: true }],
      run(args) {
        const all = commands.list();
        if (args.command === undefined) return all.map((c) => `${c.usage}  ${c.doc}`).join("\n");
        const entry = all.find((c) => c.name === args.command);
        if (entry === undefined) {
          throw engineErrors.unknownConsoleCommand({ name: String(args.command), candidates: [] });
        }
        return `${entry.usage}\n${entry.doc}`;
      },
    },
    {
      name: "spawn",
      doc:
        "Spawns a Prefab (preloading it first) at x y z, or 2 m in front of the Player Character.",
      args: [
        { name: "prefab", kind: "assetId", doc: "The Prefab's Asset ID." },
        { name: "x", kind: "number", doc: "World X in metres.", optional: true },
        { name: "y", kind: "number", doc: "World Y in metres.", optional: true },
        { name: "z", kind: "number", doc: "World Z in metres.", optional: true },
      ],
      async run(args, { game, world }) {
        const given = [args.x, args.y, args.z].filter((value) => value !== undefined).length;
        if (given !== 0 && given !== 3) throw invalid(this);
        const prefab = args.prefab as string;
        // An unknown id falls through to spawnPrefab's TAE7401 (with did-you-mean).
        if (game.assets.has(prefab)) await game.assets.preload([prefab]);
        const at = given === 3
          ? { x: args.x as number, y: args.y as number, z: args.z as number }
          : inFrontOfPlayer(world);
        const entity = spawnPrefab(world, prefab, { at });
        return `Spawned ${prefab} as Entity ${entity} at ${n(at.x)} ${n(at.y)} ${n(at.z)}`;
      },
    },
    {
      name: "teleport",
      doc: "Teleports the Player Character to x y z (physics teleport).",
      args: [
        { name: "x", kind: "number", doc: "World X in metres." },
        { name: "y", kind: "number", doc: "World Y in metres." },
        { name: "z", kind: "number", doc: "World Z in metres." },
      ],
      run(args, { world }) {
        const player = playerCharacter(world);
        if (player === undefined) {
          throw new Error("no Player Character (no Entity has playerInput)");
        }
        const to = { x: args.x as number, y: args.y as number, z: args.z as number };
        teleport(world, player.id as EntityId, to);
        return `Teleported Entity ${player.id} to ${to.x} ${to.y} ${to.z}`;
      },
    },
    {
      name: "setStyle",
      doc: "Sets the Style Preset, or transitions to it over the given seconds.",
      args: [
        { name: "preset", kind: "string", doc: "A Style Preset id (diorama, storybook, ...)." },
        { name: "seconds", kind: "number", doc: "Transition length.", optional: true },
      ],
      run(args, { game }) {
        const preset = args.preset as StylePresetId; // Game presets too; unknown: TAE4003
        if (args.seconds === undefined) game.style.set(preset);
        else game.style.transition(preset, { durationS: args.seconds as number });
        return `Style: ${preset}`;
      },
    },
    {
      name: "quality",
      doc: "Switches the Quality Preset (auto, low, medium, high); browser Games only.",
      args: [{ name: "level", kind: "string", doc: "auto, low, medium or high." }],
      async run(args, { game }) {
        const level = args.level as (typeof QUALITIES)[number];
        if (!QUALITIES.includes(level)) throw invalid(this);
        if (!isBrowser(game)) return "No renderer in a headless Game.";
        game.renderer.autoQuality = level === "auto";
        if (level !== "auto") await game.renderer.setQuality(level);
        return `Quality: ${level}`;
      },
    },
    {
      name: "timeScale",
      doc: "Sets the time scale (0..4).",
      args: [{ name: "scale", kind: "number", doc: "0 freezes, 1 is normal, 4 is the maximum." }],
      run(args, { game }) {
        const scale = args.scale as number;
        if (scale < 0 || scale > 4) throw invalid(this);
        game.time.setScale(scale);
        return `Time scale: ${scale}`;
      },
    },
    {
      name: "pause",
      doc: "Pauses the Game (Ticks stop; Frames keep rendering).",
      run: (_args, { game }) => void game.time.pause(),
    },
    {
      name: "resume",
      doc: "Resumes a paused Game.",
      run: (_args, { game }) => void game.time.resume(),
    },
    {
      name: "step",
      doc: "Advances exactly the given number of Ticks (default 1), also while paused.",
      args: [{ name: "ticks", kind: "number", doc: "Whole Ticks (>= 0).", optional: true }],
      run(args, { game }) {
        const ticks = (args.ticks as number | undefined) ?? 1;
        if (!Number.isSafeInteger(ticks) || ticks < 0) throw invalid(this);
        game.step(ticks);
        return `Stepped ${ticks} Tick(s)`;
      },
    },
    {
      name: "level",
      doc: "Loads a Level by Asset ID or code Level name.",
      args: [{ name: "level", kind: "string", doc: "level.<name> or a code Level name." }],
      async run(args, { game }) {
        await game.automation.loadLevel(args.level as string);
        return `Level: ${args.level}`;
      },
    },
    {
      name: "physicsDebug",
      doc: "Shows or hides the physics debug view.",
      args: [{ name: "on", kind: "boolean", doc: "on or off." }],
      run(args, { game }) {
        game.physics.debugView = args.on as boolean;
        return `Physics debug: ${args.on ? "on" : "off"}`;
      },
    },
    {
      name: "wireframe",
      doc: "Draws every toy material as wireframe; browser Games only.",
      args: [{ name: "on", kind: "boolean", doc: "on or off." }],
      run(args, { game }) {
        if (!isBrowser(game)) return "No renderer in a headless Game.";
        game.debug.wireframe = args.on as boolean;
        return `Wireframe: ${args.on ? "on" : "off"}`;
      },
    },
    {
      name: "locale",
      doc: "Switches the UI locale (persisted in Local Settings).",
      args: [{ name: "code", kind: "string", doc: 'A locale such as "en" or "de".' }],
      run(args, { game }) {
        game.ui.localization.setLocale(args.code as string);
        return `Locale: ${game.ui.localization.locale}`;
      },
    },
    {
      name: "bind",
      doc: "Rebinds an Action or Axis (refusing conflicts, which it prints).",
      args: [
        { name: "target", kind: "string", doc: "An Action or Axis name." },
        { name: "binding", kind: "string", doc: 'A Binding string ("KeyK", "Gamepad.South").' },
      ],
      run(args, { game }) {
        const target = args.target as BindingTarget;
        const binding = parseBindingString(args.binding as string);
        const result = game.input.bindings.rebind(target, binding, { onConflict: "refuse" });
        if (result.applied) return `Bound ${target} to ${args.binding}`;
        return result.conflicts.map((conflict) =>
          `Conflict: ${String(conflict.control)} is used by ${
            conflict.target ?? conflict.reservedBy ?? "the engine"
          } (${conflict.context})`
        ).join("\n");
      },
    },
    {
      name: "resetBindings",
      doc: "Resets one target's Bindings, or all, to the defaults.",
      args: [{ name: "target", kind: "string", doc: "An Action or Axis name.", optional: true }],
      run(args, { game }) {
        game.input.bindings.reset(args.target as BindingTarget | undefined);
        return args.target === undefined ? "Bindings reset" : `Bindings of ${args.target} reset`;
      },
    },
    {
      name: "toast",
      doc: 'Shows a toast with the text (quote it: toast "Hello there").',
      args: [{ name: "text", kind: "string", doc: "The toast text." }],
      run(args, { game }) {
        game.ui.toasts.show({ text: args.text as string });
      },
    },
  ];
  const unregister = builtins.map((command) => commands.register(command));
  return () => {
    for (const remove of unregister) remove();
  };
}
