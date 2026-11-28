/**
 * Exit criterion 3 (M03 contract §15.9): a 2 s Storybook → Diorama transition (the hulls Storybook
 * hides fade back in by opacity, never by `visible`) builds no node, pipeline or program. See
 * `style_transition_scenario.ts`.
 *
 * @module
 */

import { testStyleTransition } from "./style_transition_scenario.ts";

testStyleTransition({ name: "Storybook → Diorama", from: "storybook", to: "diorama" });
