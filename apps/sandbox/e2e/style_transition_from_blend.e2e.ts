/**
 * Exit criterion 3 (M03 contract §15.9): a 2 s transition from a 50/50 Preset Blend to Storybook
 * builds no node, pipeline or program. See `style_transition_scenario.ts`.
 *
 * @module
 */

import { testStyleTransition } from "./style_transition_scenario.ts";

testStyleTransition({
  name: "50/50 → Storybook",
  from: { blend: { diorama: 0.5, storybook: 0.5 } },
  to: "storybook",
});
