import type {} from "../mod.ts"; // the Component declarations the automation types read
import { assertEquals } from "@std/assert";
import type { AutomationHost } from "./automation.ts";
import { createGenerationAutomation } from "./automation_generation.ts";

Deno.test("__toyart.generation.whenIdle is game.generation.whenIdle; bakes are one of its queues (M24)", async () => {
  const order: string[] = [];
  const host = {
    game: {
      generation: {
        whenIdle: () => Promise.resolve().then(() => order.push("generation")),
        stats: () => ({}),
      },
    },
    renderer: {
      bakes: { whenIdle: () => Promise.resolve().then(() => order.push("bakes")) },
    },
  } as unknown as AutomationHost;
  const { generation } = createGenerationAutomation(host, (_method, fn) => fn());
  await generation.whenIdle();
  assertEquals(order, ["generation"], "texture-bakes settles inside generation.whenIdle()");
});

Deno.test("__toyart.generation.whenIdle of a headless Game has no bakes to wait for", async () => {
  const host = {
    game: { generation: { whenIdle: () => Promise.resolve(), stats: () => ({}) } },
  } as unknown as AutomationHost;
  const { generation } = createGenerationAutomation(host, (_method, fn) => fn());
  await generation.whenIdle();
});
