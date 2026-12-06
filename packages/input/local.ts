/**
 * @toyart/input/local: the lazy Local Player driver (M20 contract §2.1, §3.4). The eager
 * `localPlayers` Resource knows slot 0 only; `installLocalPlayerDriver` installs the driver that
 * adds slots 1–3: per-slot Inputs with their own device adapters, exclusive device assignment and
 * pinning, drop-in join on unused devices, leave, gamepad loss and restore, and the recording and
 * replay of one stream per extra Local Player. The engine imports this module only through one
 * dynamic `import()` when `localPlayers.max > 1` (or a recording with Local Player streams
 * replays).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { describeValue } from "./src/bindings.ts";
import { inputErrors } from "./src/input_errors.ts";
import { InputRuntime } from "./src/input_runtime.ts";
import { LocalPlayerDriverRuntime } from "./src/local/local_player_driver.ts";
import type {
  LocalPlayerDriver,
  LocalPlayerDriverOptions,
} from "./src/local/local_player_types.ts";
import { localPlayersRuntime } from "./src/local/local_players_resource.ts";

export type {
  LocalPlayerDriver,
  LocalPlayerDriverOptions,
} from "./src/local/local_player_types.ts";

/**
 * Installs the Local Player driver into the World's `localPlayers` Resource and returns it. From
 * then on `input.poll` and `input.latch` poll and latch every joined slot after slot 0,
 * `localPlayers.join`/`leave` work, and slot 0's recordings carry the extra Players' streams.
 * `options.max` must be 2–4 and `joining`/`keyboardSplit` booleans (TAE3005); a World that
 * already has a driver fails with TAE3005 too (dispose it first). `options.devices` members that
 * are omitted attach nothing (headless: pass only `getGamepads`, or nothing for replay and
 * injection). Call it outside Tick phases.
 */
export function installLocalPlayerDriver(
  world: World,
  options: LocalPlayerDriverOptions,
): LocalPlayerDriver {
  checkOptions(options);
  const resource = localPlayersRuntime(world);
  if (resource.driver !== null) {
    throw inputErrors.invalidInputOption({
      option: "installLocalPlayerDriver(world)",
      value: "a World whose localPlayers already has a driver",
      expected: "one driver per World (dispose the installed one first)",
    });
  }
  const slot0: unknown = world.resource("input");
  if (!(slot0 instanceof InputRuntime)) {
    throw new TypeError(
      'installLocalPlayerDriver: the "input" Resource is not the one createInputPlugin registers.',
    );
  }
  const driver = new LocalPlayerDriverRuntime(world, resource, slot0, options);
  resource.installDriver(driver, { max: options.max, joining: options.joining });
  resource.setSlot0Gate(driver);
  slot0.setStreamHost(driver);
  return driver;
}

/** TAE3005 for a malformed option. */
function checkOptions(options: LocalPlayerDriverOptions): void {
  const max: unknown = options?.max;
  if (!Number.isInteger(max) || (max as number) < 2 || (max as number) > 4) {
    throw inputErrors.invalidInputOption({
      option: "installLocalPlayerDriver({ max })",
      value: describeValue(max),
      expected: "an integer from 2 to 4",
    });
  }
  for (const key of ["joining", "keyboardSplit"] as const) {
    if (typeof options[key] !== "boolean") {
      throw inputErrors.invalidInputOption({
        option: `installLocalPlayerDriver({ ${key} })`,
        value: describeValue(options[key]),
        expected: "a boolean",
      });
    }
  }
  if (typeof options.devices !== "object" || options.devices === null) {
    throw inputErrors.invalidInputOption({
      option: "installLocalPlayerDriver({ devices })",
      value: describeValue(options.devices),
      expected: "an object (empty for headless)",
    });
  }
}
