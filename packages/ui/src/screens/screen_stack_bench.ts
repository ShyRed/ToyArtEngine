/**
 * PERF-05 bench (report only, `deno task bench`; M05 contract §19.5): pushing a pause Screen like
 * the sandbox's (a heading, six items in one focus group, the `menu` context, a Tick Hold, `inert`
 * on the lower layers, localization, focus) on the fake DOM. Budget: ≤ 2 ms per push. The pop and
 * the flush that removes the root run outside the measured part.
 *
 * @module
 */

import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi } from "./screen_test_support.ts";

const test = createScreenTestUi();

const pause = defineScreen({
  name: "pause",
  doc: "Bench pause menu: six items.",
  holdTicks: true,
  mount(host) {
    const title = host.ui.document!.createElement("h1");
    title.setAttribute("data-toy-screen-title", "");
    title.setAttribute("data-toy-text", "menu.paused");
    host.element.append(title);
    const list = buttonList(host, ["resume", "controls", "language", "theme", "restart", "quit"]);
    for (const button of list.querySelectorAll("button")) {
      button.setAttribute("data-toy-text", "menu.resume");
    }
    host.focusGroup(list);
  },
});

Deno.bench("ui.screens.push(pause) with six items (fake DOM)", (bench) => {
  bench.start();
  test.ui.screens.push(pause);
  bench.end();
  test.ui.screens.pop();
  test.game.step(1);
});
