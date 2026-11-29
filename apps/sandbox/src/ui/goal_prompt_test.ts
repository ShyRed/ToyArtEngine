/**
 * The sandbox goal prompt (M05 contract §16.6): on the platformer course the anchored prompt stays
 * hidden while the Player Character is far from the goal flag, and shows once one is near.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "@toyart/engine";
import {
  FakeUiDocument,
  type FakeUiElement,
} from "../../../../packages/ui/src/testing/fake_dom.ts";
import { FakeProjector } from "../../../../packages/ui/src/testing/fake_projector.ts";
import { uiRuntimeInternal } from "../../../../packages/ui/src/ui_runtime.ts";
import { sandboxLevels } from "../levels/levels_by_name.ts";
import { sandboxProject } from "../../toyart.project.ts";
import { createSandboxUiPlugin } from "./sandbox_ui_plugin.ts";
import { GOAL_PROMPT_DISTANCE_M } from "./goal_prompt.ts";

setLogLevel("physics", "error");

Deno.test("the goal prompt is hidden while the Player is far from the goal and shows when near", async () => {
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: sandboxLevels.platformerCourse,
    plugins: [createSandboxUiPlugin()],
    ui: { document },
  });
  try {
    await game.start();
    uiRuntimeInternal(game.ui).setProjector(new FakeProjector());
    game.step(3);
    const prompt = document.querySelectorAll('[data-sandbox-prompt="goal"]')[0] as
      | FakeUiElement
      | undefined;
    assert(prompt !== undefined, "the prompt is anchored over the goal");
    assert(prompt.hasAttribute("hidden"), "far from the goal: hidden");
    game.step(3);
    assert(prompt.hasAttribute("hidden"), "and it stays hidden");

    // Bring the goal next to the Player Character (the prompt System reads the goal's transform).
    const [player] = [...game.world.query({ with: ["playerInput", "transform"] })];
    const [goal] = [...game.world.query({ with: ["goal", "transform"] })];
    const at = player.transform.position;
    goal.transform!.position.x = at.x + GOAL_PROMPT_DISTANCE_M / 2;
    goal.transform!.position.y = at.y;
    goal.transform!.position.z = at.z;
    game.step(3);
    assertEquals(prompt.hasAttribute("hidden"), false, "near the goal: shown");
  } finally {
    game.stop();
  }
});
