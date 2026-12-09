/**
 * Default Grass Benders (REN-38; M21 contract §12.1): every Character with a Character Controller
 * gets a `grassBender` with the Component's default values when it appears, unless it already has
 * one, so Characters part the grass without any setup. Removing the bender afterwards keeps it
 * removed (the hook runs only when the Character appears). The bender is an implicit Component
 * (`registerImplicitComponent`): Level and Prefab saves leave it out while it holds its defaults.
 *
 * Internal module: the engine Plugin's setup installs it.
 *
 * @module
 */

import type { Unsubscribe, World } from "@toyart/core";
import { registerImplicitComponent } from "@toyart/world";

/** Installs the hook on `world` (a no-op without the `grassBender` Component); returns its removal. */
export function installDefaultGrassBenders(world: World): Unsubscribe {
  if (world.registry.component("grassBender") === undefined) return () => {};
  if (world.registry.component("characterController") === undefined) return () => {};
  const characters = world.query({ with: ["characterController"] });
  const unregister = registerImplicitComponent(
    world,
    "grassBender",
    (entity) => entity.characterController !== undefined,
  );
  const unsubscribe = characters.onEntityAdded((entity) => {
    if (entity.grassBender === undefined) world.add(entity, "grassBender");
  });
  return () => {
    unsubscribe();
    unregister();
  };
}
