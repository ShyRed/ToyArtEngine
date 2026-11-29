import { assertEquals, assertStrictEquals } from "@std/assert";
import type { World } from "@toyart/core";
import { resolveUiInput } from "./ui_input.ts";

Deno.test("resolveUiInput returns the World's input Resource", () => {
  const input = { device: "none" };
  const asked: string[] = [];
  const world = {
    resource(name: string) {
      asked.push(name);
      return input;
    },
  } as unknown as World;
  assertStrictEquals(resolveUiInput(world), input);
  assertEquals(asked, ["input"]);
});

Deno.test("no other ui source reads the input Resource directly (the local co-op seam)", async () => {
  const offenders: string[] = [];
  const root = new URL("./", import.meta.url);
  const walk = async (dir: URL, prefix: string): Promise<void> => {
    for await (const entry of Deno.readDir(dir)) {
      const name = prefix + entry.name;
      if (entry.isDirectory) {
        await walk(new URL(entry.name + "/", dir), name + "/");
      } else if (/.tsx?$/.test(entry.name) && !/_test.tsx?$/.test(entry.name)) {
        const source = await Deno.readTextFile(new URL(entry.name, dir));
        if (/resource(s*["']input["']s*)/.test(source) && name !== "ui_input.ts") {
          offenders.push(name);
        }
      }
    }
  };
  await walk(root, "");
  assertEquals(offenders, [], "use resolveUiInput(world) instead");
});
