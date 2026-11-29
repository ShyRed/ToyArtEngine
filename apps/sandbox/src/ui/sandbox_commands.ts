/**
 * The sandbox's Console Command `coinStress <on|off>` (M05 contract §16.6, exit criterion 1): it
 * switches the Tick System `sandboxUi.coinStress`, which adds one gear to
 * `sandboxProgress.gears` every Tick, so the HUD gear counter changes every Tick and the e2e
 * mutation count can prove that the DOM is written at most once per Frame.
 *
 * Off by default and only part of the sandbox UI Plugin (never of `sandboxPlugins`), so no Input
 * Recording ever runs it.
 *
 * @module
 */

import {
  type ConsoleCommands,
  defineResource,
  defineSystem,
  type ResourceData,
} from "@toyart/engine";

/** Resource "sandboxCoinStress": whether the coin stress System counts gears up every Tick. */
export const SandboxCoinStress = defineResource("sandboxCoinStress", {
  doc: "Whether sandboxUi.coinStress adds a gear every Tick (Console Command coinStress).",
  create: () => ({ enabled: false }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    sandboxCoinStress: ResourceData<typeof SandboxCoinStress>;
  }
}

/** Adds one gear per Tick while `sandboxCoinStress.enabled` is set. */
export const coinStress = defineSystem({
  doc: "While coinStress is on: sandboxProgress.gears += 1 every Tick (HUD mutation-count test).",
  run(world) {
    if (world.resource("sandboxCoinStress").enabled) {
      world.resource("sandboxProgress").gears += 1;
    }
  },
});

/** Registers `coinStress <on|off>`; returns the unregister function. */
export function registerSandboxCommands(
  commands: ConsoleCommands,
  stress: { enabled: boolean },
): () => void {
  return commands.register({
    name: "coinStress",
    doc: "Adds one gear every Tick while on, so the HUD gear counter changes every Tick.",
    args: [{ name: "state", kind: "boolean", doc: "on or off" }],
    run: ({ state }) => {
      stress.enabled = state === true;
      return `coinStress ${stress.enabled ? "on" : "off"}`;
    },
  });
}
