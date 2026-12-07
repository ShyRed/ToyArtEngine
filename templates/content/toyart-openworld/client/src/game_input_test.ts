/**
 * Touch reachability: on a phone every Action the Open World needs (`jump`, `interact`, which
 * places in Build Mode, `toggleBuild`, `dash`, which removes, and `menuRight`, the next palette
 * entry) has one on-screen button in the Touch Layout of every Perspective, and the keyboard and
 * gamepad Bindings stay.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { defaultInputOptions, type Perspective } from "@toyart/engine";
import { gameInputOptions, gameTouchLayouts } from "./game_input.ts";

/** The touch button Binding of an Action, from the Game's options over the engine defaults. */
function touchButtonOf(action: string): string | undefined {
  const actions: Record<string, readonly unknown[] | undefined> = {
    ...defaultInputOptions.actions,
    ...gameInputOptions.actions,
  };
  return actions[action]?.find((binding): binding is string =>
    typeof binding === "string" && binding.startsWith("Touch.Button")
  );
}

const PERSPECTIVES: readonly Perspective[] = ["sideScroller", "topDown", "full3d"];

Deno.test("every Open World Action has a touch button in every Touch Layout", () => {
  for (const action of ["jump", "interact", "toggleBuild", "dash", "menuRight"]) {
    const binding = touchButtonOf(action);
    assert(binding !== undefined, `${action} has a Touch.Button* Binding`);
    for (const perspective of PERSPECTIVES) {
      const buttons = gameTouchLayouts[perspective].controls.filter((control) =>
        control.kind === "button" && control.binding === binding
      );
      assertEquals(buttons.length, 1, `${perspective} has one button for ${action} (${binding})`);
    }
  }
  assertEquals(gameInputOptions.touchLayouts, gameTouchLayouts);
});

Deno.test("the touch Bindings keep the engine's keyboard and gamepad Bindings", () => {
  const actions = gameInputOptions.actions!;
  for (const binding of defaultInputOptions.actions.dash) assert(actions.dash!.includes(binding));
  for (const binding of defaultInputOptions.actions.menuRight) {
    assert(actions.menuRight!.includes(binding));
  }
  assertEquals(actions.toggleBuild, ["KeyB", "Gamepad.North", "Touch.ButtonC"]);
});

Deno.test("the Touch Layouts have unique control ids and one button per Binding", () => {
  for (const perspective of PERSPECTIVES) {
    const controls = gameTouchLayouts[perspective].controls;
    const ids = controls.map((control) => control.id);
    assertEquals(new Set(ids).size, ids.length, `${perspective} ids are unique`);
    const bindings = controls.flatMap((control) => control.binding ?? []);
    assertEquals(new Set(bindings).size, bindings.length, `${perspective} bindings are unique`);
  }
});
