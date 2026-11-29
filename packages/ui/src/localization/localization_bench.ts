/**
 * PERF-05 bench (report only, `deno task bench`; M05 contract §19.5): a locale switch with 100
 * bound texts (`setLocale` plus the next flush: format and write on the fake DOM). Budget ≤ 2 ms.
 *
 * @module
 */

import { captureLogs } from "@toyart/core";
import { createTestUi } from "../testing/ui_test_kit.ts";

const logs = captureLogs();
const { game, ui, document } = createTestUi();
const strings = (locale: string, word: string) => ({
  type: "stringTable" as const,
  formatVersion: 1 as const,
  id: `data.strings-bench-${locale}`,
  locale,
  strings: Object.fromEntries(
    Array.from({ length: 100 }, (_, i) => [
      `bench.text${i}`,
      `{count, plural, one {# ${word}} other {# ${word}s}} ${i}`,
    ]),
  ),
});
ui.localization.addTable(strings("en", "gear"));
ui.localization.addTable(strings("de", "Zahnrad"));
const panel = document!.createElement("div");
for (let i = 0; i < 50; i++) {
  const span = document!.createElement("span");
  ui.message(span, `bench.text${i}`, { count: () => i });
  panel.append(span);
}
for (let i = 50; i < 100; i++) {
  const span = document!.createElement("span");
  span.setAttribute("data-toy-text", `bench.text${i}`);
  span.setAttribute("data-toy-args", `{"count": ${i}}`);
  panel.append(span);
}
ui.mount("center", panel);
game.step(1);
logs.dispose();

let german = false;

Deno.bench("setLocale + flush with 100 bound texts", () => {
  german = !german;
  ui.localization.setLocale(german ? "de" : "en");
  game.step(1);
});
