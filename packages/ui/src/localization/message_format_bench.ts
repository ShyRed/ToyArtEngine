/**
 * PERF-05 bench (report only, `deno task bench`; M05 contract §19.5): compiling 200 messages
 * (parse + compile), from the engine tables plus plural-heavy Game-style messages. Budget ≤ 3 ms.
 *
 * @module
 */

import { ENGINE_STRING_TABLES } from "./engine_strings.ts";
import { compileMessage } from "./message_format.ts";

const engine = Object.values(ENGINE_STRING_TABLES[0].strings);
const game = Array.from(
  { length: 200 },
  (_, i) => `{count, plural, =0 {No gears ${i}} one {# gear} other {# gears}} of {max, number}`,
);
const messages = [...engine, ...game].slice(0, 200);

const compiledPlural = compileMessage(game[0]);
let sink = 0;

Deno.bench("compileMessage × 200 (engine en table + Game plurals)", () => {
  for (const message of messages) sink += compileMessage(message).source.length;
});

Deno.bench("format a compiled plural (cached Intl objects)", () => {
  sink += compiledPlural.format({ count: sink % 7, max: 10 }, "de").length;
});
