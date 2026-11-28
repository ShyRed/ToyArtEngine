/**
 * Exit criterion 3 (M03 contract §15.9): a 2 s Diorama → Storybook transition (Storybook hides the
 * `characters` and `interactive` hulls that Diorama shows) builds no node, pipeline or program.
 * See `style_transition_scenario.ts`.
 *
 * @module
 */

import { testStyleTransition } from "./style_transition_scenario.ts";

testStyleTransition({ name: "Diorama → Storybook", from: "diorama", to: "storybook" });
