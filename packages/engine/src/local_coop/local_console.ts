/**
 * The local co-op Console Commands (M20 contract §12.5): `coop.join [keyboard|keyboardRight|pad
 * <n>]`, `coop.leave <slot>` and `coop.list`. Registered with the built-in commands behind the
 * literal dev gate (M05 §15.2), so a plain production build drops this module. No top-level side
 * effects.
 *
 * @module
 */

import type { LocalPlayerDevice, LocalPlayerSlot } from "@toyart/input";
import { engineErrors } from "../engine_errors.ts";
import {
  type ConsoleCommand,
  type ConsoleCommands,
  consoleUsage,
} from "../dev/console/console_commands.ts";
import { describeDevice } from "./automation_local.ts";

/**
 * Registers the co-op commands on `commands`; returns a function that unregisters them. Call it
 * only behind the literal dev gate (§15.2).
 */
export function registerLocalCoopCommands(commands: ConsoleCommands): () => void {
  const invalid = (command: ConsoleCommand, detail: string) =>
    engineErrors.invalidConsoleArguments({
      name: command.name,
      usage: `${consoleUsage(command)} (${detail})`,
    });

  const joinCommand: ConsoleCommand = {
    name: "coop.join",
    doc:
      "Joins a Local Player on the keyboard (default), its right half, or gamepad n (local co-op).",
    args: [
      {
        name: "device",
        kind: "string",
        doc: "keyboard, keyboardRight or pad (default keyboard).",
        optional: true,
      },
      { name: "pad", kind: "number", doc: "The gamepad index after pad.", optional: true },
    ],
    run(args, { game }) {
      const kind = args.device === undefined ? "keyboard" : String(args.device);
      let device: LocalPlayerDevice;
      if (kind === "keyboard") device = { kind: "keyboard" };
      else if (kind === "keyboardRight") device = { kind: "keyboard", preset: "keyboardRightHand" };
      else if (kind === "pad" && Number.isInteger(args.pad)) {
        device = { kind: "gamepad", pad: args.pad as number };
      } else throw invalid(joinCommand, "device must be keyboard, keyboardRight or pad <n>");
      const player = game.localPlayers.join(device);
      return `Player ${player.slot + 1} joined on ${describeDevice(player.device)}`;
    },
  };

  const leaveCommand: ConsoleCommand = {
    name: "coop.leave",
    doc: "Makes a Local Player leave (slots 1–3; slot 0 stays).",
    args: [{ name: "slot", kind: "number", doc: "The slot, 1..3." }],
    run(args, { game }) {
      const slot = Number(args.slot);
      if (!Number.isInteger(slot) || slot < 1 || slot > 3) {
        throw invalid(leaveCommand, "slot must be 1, 2 or 3");
      }
      game.localPlayers.leave(slot as LocalPlayerSlot);
      return `Player ${slot + 1} left`;
    },
  };

  const listCommand: ConsoleCommand = {
    name: "coop.list",
    doc: "Lists the joined Local Players: slot, device, state, join Tick and Character.",
    run(_args, { game }) {
      const local = game.localPlayers;
      const lines = local.players.map((player) =>
        `P${player.slot + 1} slot ${player.slot} ${
          describeDevice(player.device)
        } ${player.state} joinTick ${player.joinTick} character ${
          local.character(player.slot) ?? "none"
        }`
      );
      return [`${local.count}/${local.max} Local Players`, ...lines].join("\n");
    },
  };

  const unregister = [joinCommand, leaveCommand, listCommand].map((command) =>
    commands.register(command)
  );
  return () => unregister.forEach((remove) => remove());
}
