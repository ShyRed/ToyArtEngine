import { assertEquals, assertThrows } from "@std/assert";
import { JsoncSyntaxError, parseJsonc } from "./jsonc.ts";

Deno.test("parseJsonc reads plain JSON like JSON.parse", () => {
  const text = '{"a": [1, -2.5e3, true, false, null], "b": {"c": "x\\"y\\u00e9"}}';
  assertEquals(parseJsonc(text), JSON.parse(text));
  assertEquals(parseJsonc("[]"), []);
  assertEquals(parseJsonc(' "text" '), "text");
});

Deno.test("parseJsonc accepts comments, trailing commas and a byte order mark", () => {
  const byteOrderMark = String.fromCharCode(0xfeff);
  const text = byteOrderMark + '{\n  // line\n  "a": 1, /* block */\n  "b": [1, 2,],\n}\n';
  assertEquals(parseJsonc(text), { a: 1, b: [1, 2] });
});

Deno.test("parseJsonc names the line and column of a syntax error", () => {
  const error = assertThrows(() => parseJsonc('{\n  "a": 1\n  "b": 2\n}'), JsoncSyntaxError);
  assertEquals([error.line, error.column], [3, 3]);
  assertEquals(error.message, 'Expected "," or "}" at line 3, column 3');

  const unterminated = assertThrows(() => parseJsonc('{"a": "x'), JsoncSyntaxError);
  assertEquals([unterminated.line, unterminated.column], [1, 7]);
  assertThrows(() => parseJsonc("{} x"), JsoncSyntaxError, "after the JSON value");
  assertThrows(() => parseJsonc("{'a': 1}"), JsoncSyntaxError, "property name");
  assertThrows(() => parseJsonc("/* open"), JsoncSyntaxError, "block comment");
  assertThrows(() => parseJsonc('{"a": }'), JsoncSyntaxError, "Unexpected character");
});
