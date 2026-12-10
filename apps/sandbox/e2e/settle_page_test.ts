import { assertEquals } from "@std/assert";
import type { PendingWork } from "@toyart/engine";
import { changedQueues } from "./settle_page.ts";

function snapshot(queues: PendingWork["queues"]): PendingWork {
  let total = 0;
  for (const { pending } of Object.values(queues)) total += pending;
  return { total, queues };
}

Deno.test("changedQueues names queues whose completed changed or that are pending", () => {
  const before = snapshot({
    "texture-bakes": { pending: 0, completed: 4 },
    "asset-loads": { pending: 0, completed: 10 },
    "grass-heights": { pending: 0, completed: 2 },
  });
  const after = snapshot({
    "texture-bakes": { pending: 0, completed: 5 },
    "asset-loads": { pending: 0, completed: 10 },
    "grass-heights": { pending: 1, completed: 2 },
  });
  assertEquals(changedQueues(before, after), ["texture-bakes", "grass-heights"]);
  assertEquals(changedQueues(before, before), []);
});
