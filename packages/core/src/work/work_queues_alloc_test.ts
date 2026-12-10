/**
 * I4 allocation gate of the Work Queue counters (QA-24, M24 contract §1, §11.1; `deno task
 * test:alloc`): the per-Frame poll of a quiet settle (`anyPending` over every queue's `pending()`)
 * and the counted queues' `started`/`finished`/`completed` allocate nothing once warm. Runs only
 * with `--v8-flags=--expose-gc`; ignored under plain `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import { createCountedQueue } from "./counted_queue.ts";
import type { WorkQueue } from "./work_queue.ts";
import { anyPending, createWorkQueues } from "./work_queues.ts";

Deno.test({
  name: "polling pending() over the registered Work Queues allocates nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const work = createWorkQueues();
    const counted = ["asset-loads", "sfx-renders", "generation-cache-writes", "texture-bakes"]
      .map((name) => createCountedQueue(name));
    for (const queue of counted) work.register(queue);
    const queues: readonly WorkQueue[] = work.list();
    let total = 0;
    await assertNoAllocation({
      label: "anyPending() and counted queue counters",
      warmUp: 2_000,
      iteration: () => {
        const queue = counted[total & 3];
        queue.started();
        if (anyPending(queues)) total++;
        queue.finished();
        if (!anyPending(queues)) total += queue.completed() & 1;
      },
    });
  },
});
