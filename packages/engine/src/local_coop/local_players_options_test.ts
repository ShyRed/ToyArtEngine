/**
 * `localPlayers` options (M20 contract §12.1, §15.1): defaults, the per-field merge of the
 * Project's and the Game's options, and TAE9030 for a bad value from `resolveLocalPlayersOptions`,
 * `defineProject` and `createGame`.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { createGame, defineProject } from "../../mod.ts";
import { LOCAL_CO_OP_OFF, resolveLocalPlayersOptions } from "./local_players_options.ts";

/** The `code` and `details.option` of what `run` throws. */
function failure(run: () => unknown): { code: string; option: unknown } {
  try {
    run();
  } catch (error) {
    const typed = error as { code?: string; details?: { option?: unknown } };
    return { code: typed.code ?? String(error), option: typed.details?.option };
  }
  throw new Error("expected a throw");
}

Deno.test("without options local co-op is off: max 1, no joining", () => {
  assertEquals(resolveLocalPlayersOptions(undefined, undefined), LOCAL_CO_OP_OFF);
  assertEquals(LOCAL_CO_OP_OFF.max, 1);
  assertEquals(LOCAL_CO_OP_OFF.joining, false);
});

Deno.test("defaults for max 4, and the Game's fields win over the Project's per field", () => {
  assertEquals(resolveLocalPlayersOptions({ max: 4 }, undefined), {
    max: 4,
    joining: true,
    keyboardSplit: true,
    deviceLost: "pausePlayer",
    prefab: null,
    arrows: true,
    badges: true,
  });
  const merged = resolveLocalPlayersOptions(
    { max: 3, prefab: "prefab.hero", arrows: false },
    { max: 2, deviceLost: "pauseGame" },
  );
  assertEquals(merged.max, 2);
  assertEquals(merged.prefab, "prefab.hero");
  assertEquals(merged.arrows, false);
  assertEquals(merged.deviceLost, "pauseGame");
  assertEquals(resolveLocalPlayersOptions({ max: 1, joining: true }, undefined).joining, false);
});

Deno.test("bad values are TAE9030 naming the option", () => {
  const cases: [unknown, string][] = [
    [{ max: 0 }, "max"],
    [{ max: 5 }, "max"],
    [{ max: 2.5 }, "max"],
    [{ max: 2, joining: "yes" }, "joining"],
    [{ max: 2, badges: 1 }, "badges"],
    [{ max: 2, deviceLost: "pauseAll" }, "deviceLost"],
    [{ max: 2, prefab: "" }, "prefab"],
    [{ max: 2, prefab: 7 }, "prefab"],
    [42, "(the options object)"],
  ];
  for (const [options, option] of cases) {
    // deno-lint-ignore no-explicit-any
    const result = failure(() => resolveLocalPlayersOptions(undefined, options as any));
    assertEquals(result, { code: "TAE9030", option }, JSON.stringify(options));
  }
});

Deno.test("defineProject and createGame raise TAE9030", () => {
  assertEquals(
    failure(() =>
      defineProject({
        name: "coop-bad",
        projectUrl: new URL("./", import.meta.url).href,
        localPlayers: { max: 9 },
      })
    ).code,
    "TAE9030",
  );
  assertThrows(() => createGame({ headless: true, localPlayers: { max: 0 } }));
  assertEquals(
    failure(() =>
      createGame({ headless: true, localPlayers: { max: 2, deviceLost: "x" as never } })
    )
      .option,
    "deviceLost",
  );
});
