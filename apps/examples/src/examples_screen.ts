/**
 * The list page of the examples app: Screen `examples.list` over an empty Level, one menu entry per
 * example (titled from the String Table). Choosing one loads the page again with
 * `?example=<name>`, which runs that example (`main.ts`).
 *
 * @module
 */

import { defineLevel, defineScreen, menuList, type ScreenDefinition } from "@toyart/engine";
import { EXAMPLES } from "./examples_list.ts";
import { ground } from "./example_scene.ts";

/** The Level behind the list: a plain felt board. */
export const listLevel = defineLevel({
  name: "examplesList",
  perspective: "topDown",
  entities: [ground(12, 8, "cream")],
  setup(world) {
    world.spawn({ name: { value: "camera" }, camera: { rig: "auto" } });
  },
});

/** Opens one example: the same page with `?example=<name>`, keeping the other URL options. */
export type OpenExample = (name: string) => void;

/** The list Screen; `open` is called with the chosen example's name. */
export function examplesScreen(open: OpenExample): ScreenDefinition {
  return defineScreen({
    name: "examples.list",
    doc: "The list of Gameplay Kit examples; choosing one opens it.",
    labelKey: "examples.list",
    dismissible: false,
    mount(host) {
      const document = host.ui.document;
      const list = menuList(host.ui, {
        items: EXAMPLES.map((example) => ({ id: example.name, labelKey: example.titleKey })),
        onPress: open,
      });
      if (document !== null) {
        const title = document.createElement("h1");
        title.setAttribute("class", "toy-heading");
        title.setAttribute("data-toy-screen-title", "");
        title.setAttribute("data-toy-text", "examples.list");
        host.element.append(title);
      }
      host.element.append(list.element);
      host.focusGroup(list.element);
      return { dispose: () => list.dispose() };
    },
  });
}
