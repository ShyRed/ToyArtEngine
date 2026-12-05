/**
 * The audio Console Commands (M14 contract §16.5): `audio.play <soundRef>`, `audio.sfx <name>
 * [json patch]`, `audio.snapshot <name|none>` and `audio.stats`. Registered with the built-in
 * commands, behind the literal dev gate (M05 §15.2), so a plain production build drops this
 * module. No top-level side effects.
 *
 * `audio.sfx` is the live "tweak a boing" demo: it merges the patch into the preset, defines the
 * result as a Game SFX Preset (under the same name when it is a Game preset, as `<name>Tweak`
 * when it is shipped, since shipped names cannot be redefined: TAE9807) and plays it.
 *
 * @module
 */

import type { SfxPreset } from "@toyart/procgen";
import { engineErrors } from "../engine_errors.ts";
import {
  type ConsoleCommand,
  type ConsoleCommands,
  consoleUsage,
} from "../dev/console/console_commands.ts";
import { loadAudioLazy } from "./audio_lazy_types.ts";

/** A JSON object (not an array). */
type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Deep-merges `patch` over `base`: objects key by key; arrays of objects element by element (so
 * `{"layers":[{"pitch":{"startHz":300}}]}` changes the first layer's start pitch); any other value
 * (numbers, strings, number tuples) replaces.
 */
export function mergeSfxPatch(base: unknown, patch: unknown): unknown {
  if (isObject(base) && isObject(patch)) {
    const merged: JsonObject = { ...base };
    for (const [key, value] of Object.entries(patch)) merged[key] = mergeSfxPatch(base[key], value);
    return merged;
  }
  if (Array.isArray(base) && Array.isArray(patch) && patch.some(isObject)) {
    const length = Math.max(base.length, patch.length);
    return Array.from(
      { length },
      (_, i) => i < patch.length ? mergeSfxPatch(base[i], patch[i]) : base[i],
    );
  }
  return patch === undefined ? base : patch;
}

/** Parses a JSON patch; single quotes are accepted for console convenience. */
export function parseSfxPatch(text: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = JSON.parse(text.replaceAll("'", '"'));
  }
  if (!isObject(value)) throw new Error("the patch must be a JSON object");
  return value;
}

/**
 * Registers the audio commands on `commands`; returns a function that unregisters them. Call it
 * only behind the literal dev gate (§15.2).
 */
export function registerAudioCommands(commands: ConsoleCommands): () => void {
  const invalid = (command: ConsoleCommand, detail: string) =>
    engineErrors.invalidConsoleArguments({
      name: command.name,
      usage: `${consoleUsage(command)} (${detail})`,
    });

  const sfxCommand: ConsoleCommand = {
    name: "audio.sfx",
    doc: "Tweaks an SFX Preset with a JSON patch and plays it (shipped presets as <name>Tweak).",
    args: [
      { name: "name", kind: "string", doc: "An SFX Preset name (boing, plink, ...)." },
      {
        name: "patch",
        kind: "string",
        doc: 'A quoted JSON object merged into the preset, e.g. "{\\"jitter\\":{\\"pitch\\":0}}".',
        optional: true,
      },
    ],
    async run(args, { game }) {
      const name = String(args.name);
      const { SHIPPED_SFX_PRESETS } = await loadAudioLazy();
      const shipped = SHIPPED_SFX_PRESETS[name];
      const base = shipped ?? game.audio.sfx.get(name);
      if (base === null || base === undefined) {
        throw invalid(sfxCommand, `unknown SFX Preset "${name}"`);
      }
      let patch: JsonObject = {};
      if (args.patch !== undefined) {
        try {
          patch = parseSfxPatch(String(args.patch));
        } catch (error) {
          throw invalid(sfxCommand, error instanceof Error ? error.message : String(error));
        }
      }
      const target = shipped === undefined ? name : `${name}Tweak`;
      const preset = { ...(mergeSfxPatch(base, patch) as SfxPreset), name: target };
      game.audio.sfx.define(preset);
      const id = game.audio.play(`sfx.${target}`);
      return id === 0
        ? `Defined sfx.${target} (not played: audio is ${game.audio.state})`
        : `Defined and played sfx.${target} (SoundId ${id})`;
    },
  };

  const audioCommands: ConsoleCommand[] = [
    {
      name: "audio.play",
      doc: "Plays a Sound Reference (audio.*, sfx.*, feel.*).",
      args: [{ name: "sound", kind: "string", doc: "The Sound Reference." }],
      run(args, { game }) {
        const id = game.audio.play(String(args.sound));
        return id === 0
          ? `Not played (audio is ${game.audio.state})`
          : `Playing ${args.sound} (SoundId ${id})`;
      },
    },
    sfxCommand,
    {
      name: "audio.snapshot",
      doc: "Fades to a Mix Snapshot (pause, underwater, ...), or back to none.",
      args: [{ name: "name", kind: "string", doc: 'A Mix Snapshot name, or "none".' }],
      run(args, { game }) {
        const name = String(args.name);
        game.audio.mixer.setSnapshot(name === "none" ? null : name);
        return name === "none" ? "Mix Snapshot cleared" : `Mix Snapshot ${name}`;
      },
    },
    {
      name: "audio.stats",
      doc: "Prints the audio state, voices, pool and SFX cache stats.",
      run(_args, { game }) {
        return JSON.stringify(game.audio.stats());
      },
    },
  ];
  const unregister = audioCommands.map((command) => commands.register(command));
  return () => unregister.forEach((remove) => remove());
}
