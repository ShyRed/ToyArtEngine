/**
 * Invariant P2 (M02 contract §1, §7.2): World Positions and Rapier translations are converted only
 * in `origin_convert.ts`.
 */

import { assertEquals } from "@std/assert";
import { toPhysicsPosition, toWorldPosition } from "./origin_convert.ts";

Deno.test("conversion round-trips through the Floating Origin", () => {
  const origin = { x: 1000, y: -20, z: 3.5 };
  const relative = toPhysicsPosition({ x: 0, y: 0, z: 0 }, { x: 1001.25, y: -19, z: 3.5 }, origin);
  assertEquals(relative, { x: 1.25, y: 1, z: 0 });
  assertEquals(toWorldPosition({ x: 0, y: 0, z: 0 }, relative, origin), {
    x: 1001.25,
    y: -19,
    z: 3.5,
  });
});

Deno.test("no physics file except origin_convert.ts uses core's origin helpers", async () => {
  const root = new URL("../", import.meta.url);
  const offenders: string[] = [];
  async function scan(dir: URL, prefix: string): Promise<void> {
    for await (const entry of Deno.readDir(dir)) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory) {
        await scan(new URL(`${entry.name}/`, dir), `${path}/`);
        continue;
      }
      if (!entry.name.endsWith(".ts") || path.startsWith("sync/origin_convert")) continue;
      const source = await Deno.readTextFile(new URL(entry.name, dir));
      if (/\b(toOriginRelative|fromOriginRelative)\b/.test(source)) offenders.push(path);
    }
  }
  await scan(root, "");
  assertEquals(offenders, []);
});
