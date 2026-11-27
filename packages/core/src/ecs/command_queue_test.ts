import { assertEquals, assertStrictEquals } from "@std/assert";
import { CommandQueue } from "./command_queue.ts";
import type { Entity, EntityId } from "./entity.ts";

const entity = { id: 1 as EntityId } as Entity;

Deno.test("CommandQueue keeps FIFO order, also for commands pushed while draining", () => {
  const queue = new CommandQueue();
  queue.push("spawn", entity, "", undefined);
  queue.push("add", entity, "hidden", { a: 1 });
  const seen: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    seen.push(queue.at(i).kind);
    if (i === 0) queue.push("remove", entity, "hidden", undefined);
  }
  assertEquals(seen, ["spawn", "add", "remove"]);
});

Deno.test("CommandQueue reuses its records and drops references on clear", () => {
  const queue = new CommandQueue();
  queue.push("add", entity, "hidden", { a: 1 });
  const record = queue.at(0);
  queue.clear();
  assertEquals(queue.length, 0);
  assertEquals(record.data, undefined);
  assertEquals(record.entity.id, 0);
  queue.push("despawn", entity, "", undefined);
  assertStrictEquals(queue.at(0), record);
  assertEquals(record.kind, "despawn");
});
