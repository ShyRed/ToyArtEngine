/**
 * The render Work Queues of one backend (QA-24, M24 contract §3.4): `generated-content`,
 * `texture-bakes`, `impostor-bakes`, `grass-heights`, `scene-compiles` and `quality-switch`. The
 * browser backend registers them in the World's Work Queue Registry when it is created and
 * unregisters them when it is disposed (a Device Loss replacement registers its own).
 *
 * Internal module.
 *
 * @module
 */

import type { WorkQueue, World } from "@toyart/core";
import type { GeneratedContent } from "../generated/generated_content.ts";
import type { SceneCompileLock } from "../post/scene_compile_lock.ts";
import type { VisualMembers } from "../visual_members.ts";

/** What a render queue needs from a Quality controller. */
export interface QualitySwitchWork {
  readonly busy: boolean;
  readonly completed: number;
  whenIdle(): Promise<void>;
}

/** The parts of a backend that own asynchronous work. */
export interface RenderWorkOwners {
  readonly generated: GeneratedContent;
  readonly visual: VisualMembers;
  readonly compiles: SceneCompileLock;
  readonly quality: QualitySwitchWork;
}

/** The backend's render queues, in the §3.4 order. */
export function renderWorkQueues(owners: RenderWorkOwners): readonly WorkQueue[] {
  const { generated, visual, compiles, quality } = owners;
  return [
    {
      name: "generated-content",
      pending: () => generated.workPending,
      completed: () => generated.completed,
      whenIdle: () => generated.whenIdle(),
    },
    visual.bakes.workQueue,
    visual.impostors.workQueue,
    visual.grass.workQueue,
    {
      name: "scene-compiles",
      // A capture's own compile is not queue work (scene_compile_lock.ts, M24 §3.4 note (CI)).
      pending: () => (compiles.queuePending > 0 ? 1 : 0),
      completed: () => compiles.completed,
      whenIdle: () => compiles.idle(),
    },
    {
      name: "quality-switch",
      pending: () => (quality.busy ? 1 : 0),
      completed: () => quality.completed,
      whenIdle: () => quality.whenIdle(),
    },
  ];
}

/** Registers the backend's render queues in `world`; returns the unregister function. */
export function registerRenderWorkQueues(world: World, owners: RenderWorkOwners): () => void {
  const work = world.resource("workQueues");
  const unregister = renderWorkQueues(owners).map((queue) => work.register(queue));
  return () => {
    for (const remove of unregister) remove();
  };
}
