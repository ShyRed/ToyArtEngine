import { assertEquals, assertStrictEquals } from "@std/assert";
import type { World } from "@toyart/core";
import { MenuInput } from "./screens/menu_input.ts";
import { resolveUiInput } from "./ui_input.ts";

Deno.test("resolveUiInput returns a Menu Input over the input and localPlayers Resources", () => {
  const input = { device: "gamepad", deviceVersion: 3 };
  const asked: string[] = [];
  const world = {
    resource(name: string) {
      asked.push(name);
      if (name === "localPlayers") throw new Error("TAE1202");
      return input;
    },
  } as unknown as World;
  const menu = resolveUiInput(world);
  assertEquals(menu instanceof MenuInput, true);
  assertEquals(asked, ["input", "localPlayers"]);
  assertStrictEquals(menu.current, input);
  assertEquals(menu.device, "gamepad");
  assertEquals(menu.deviceVersion, 3);
  assertEquals(menu.players.map((player) => player.slot), [0]);
});

Deno.test("no other ui source reads the input Resource directly (the local co-op seam)", async () => {
  const offenders: string[] = [];
  const root = new URL("./", import.meta.url);
  const walk = async (dir: URL, prefix: string): Promise<void> => {
    for await (const entry of Deno.readDir(dir)) {
      const name = prefix + entry.name;
      if (entry.isDirectory) {
        await walk(new URL(entry.name + "/", dir), name + "/");
      } else if (/\.tsx?$/.test(entry.name) && !/_test\.tsx?$/.test(entry.name)) {
        const source = await Deno.readTextFile(new URL(entry.name, dir));
        if (/resource\(\s*["']input["']\s*\)/.test(source) && name !== "ui_input.ts") {
          offenders.push(name);
        }
      }
    }
  };
  await walk(root, "");
  assertEquals(offenders, [], "use resolveUiInput(world) instead");
});
