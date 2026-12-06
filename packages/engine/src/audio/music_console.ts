/**
 * The music Console Commands (M15 contract §11.4): `music.style <id> [area]`,
 * `music.intensity <0..1>`, `music.section <name>`, `music.layer <name> <on|off|auto>`,
 * `music.midi <midi.id>`, `music.stop` and `music.stats`. Registered with the audio commands,
 * behind the literal dev gate (M05 §15.2), so a plain production build drops this module. No
 * top-level side effects.
 *
 * @module
 */

import { engineErrors } from "../engine_errors.ts";
import {
  type ConsoleCommand,
  type ConsoleCommands,
  consoleUsage,
} from "../dev/console/console_commands.ts";

/** `music.layer` states: on, off, or back to intensity. */
const LAYER_STATES: Readonly<Record<string, boolean | null>> = { on: true, off: false, auto: null };

/**
 * Registers the music commands on `commands`; returns a function that unregisters them. Call it
 * only behind the literal dev gate (§15.2).
 */
export function registerMusicCommands(commands: ConsoleCommands): () => void {
  const invalid = (command: ConsoleCommand, detail: string) =>
    engineErrors.invalidConsoleArguments({
      name: command.name,
      usage: `${consoleUsage(command)} (${detail})`,
    });

  const intensityCommand: ConsoleCommand = {
    name: "music.intensity",
    doc: "Sets the music intensity target; layers change on the next bar.",
    args: [{ name: "value", kind: "number", doc: "Intensity, 0..1." }],
    run(args, { game }) {
      const value = Number(args.value);
      if (!(value >= 0 && value <= 1)) throw invalid(intensityCommand, "value must be in 0..1");
      game.audio.music.intensity = value;
      return `Music intensity ${value}`;
    },
  };

  const layerCommand: ConsoleCommand = {
    name: "music.layer",
    doc: "Forces a Music Layer on or off from the next bar, or returns it to the intensity.",
    args: [
      { name: "name", kind: "string", doc: "A layer of the current score (base, melody, ...)." },
      { name: "state", kind: "string", doc: "on, off or auto." },
    ],
    run(args, { game }) {
      const state = String(args.state);
      if (!(state in LAYER_STATES)) throw invalid(layerCommand, "state must be on, off or auto");
      game.audio.music.setLayer(String(args.name), LAYER_STATES[state]);
      return `Music Layer ${args.name} ${state}`;
    },
  };

  const musicCommands: ConsoleCommand[] = [
    {
      name: "music.style",
      doc: "Generates and plays a song of a Music Style (cozy-village, bouncy-meadow, ...).",
      args: [
        { name: "style", kind: "string", doc: "A Music Style id." },
        {
          name: "area",
          kind: "string",
          doc: 'Area name for the seed (default "default").',
          optional: true,
        },
      ],
      run(args, { game }) {
        const area = args.area === undefined ? undefined : String(args.area);
        game.audio.music.playStyle(String(args.style), area === undefined ? {} : { area });
        return `Playing style ${args.style}${area === undefined ? "" : ` (area ${area})`}`;
      },
    },
    intensityCommand,
    {
      name: "music.section",
      doc: "Switches the current score to a Music Section on the next bar.",
      args: [{ name: "name", kind: "string", doc: "A section of the current score." }],
      run(args, { game }) {
        game.audio.music.setSection(String(args.name));
        return `Music Section ${args.name} on the next bar`;
      },
    },
    layerCommand,
    {
      name: "music.midi",
      doc: "Plays a midi.* Asset through the Toy Instruments.",
      args: [{ name: "id", kind: "string", doc: "A midi.* Asset ID." }],
      run(args, { game }) {
        game.audio.music.playMidi(String(args.id));
        return `Playing ${args.id}`;
      },
    },
    {
      name: "music.stop",
      doc: "Fades out whatever music plays.",
      run(_args, { game }) {
        game.audio.music.stop();
        return "Music stopped";
      },
    },
    {
      name: "music.stats",
      doc: "Prints the music stats: source, score, section, intensity, notes and bank.",
      run(_args, { game }) {
        return JSON.stringify(game.audio.stats().music);
      },
    },
  ];
  const unregister = musicCommands.map((command) => commands.register(command));
  return () => unregister.forEach((remove) => remove());
}
