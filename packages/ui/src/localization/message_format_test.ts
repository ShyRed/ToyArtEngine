import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { compileMessage, formatMessageReporting } from "./message_format.ts";

const PARTS_EN = "{count, plural, one {# part} other {# parts}} of {max}";
const PARTS_DE = "{count, plural, one {# Teil} other {# Teile}} von {max}";

function syntaxError(source: string): ToyArtError {
  const error = assertThrows(() => compileMessage(source));
  if (!isToyArtError(error)) throw error;
  assertEquals(error.code, "TAE9501");
  return error;
}

Deno.test("plain text and simple arguments", () => {
  assertEquals(compileMessage("Hello").format(undefined, "en"), "Hello");
  assertEquals(compileMessage("Hi {name}!").format({ name: "Toy" }, "en"), "Hi Toy!");
  assertEquals(compileMessage("{a}{b}").format({ a: "x", b: "y" }, "en"), "xy");
});

Deno.test("en plurals for 0, 1, 2 and 5 (exit criterion 5)", () => {
  const message = compileMessage(PARTS_EN);
  assertEquals(message.format({ count: 0, max: 5 }, "en"), "0 parts of 5");
  assertEquals(message.format({ count: 1, max: 5 }, "en"), "1 part of 5");
  assertEquals(message.format({ count: 2, max: 5 }, "en"), "2 parts of 5");
  assertEquals(message.format({ count: 5, max: 5 }, "en"), "5 parts of 5");
});

Deno.test("de plurals for 0, 1, 2 and 5 (exit criterion 5)", () => {
  const message = compileMessage(PARTS_DE);
  assertEquals(message.format({ count: 0, max: 5 }, "de"), "0 Teile von 5");
  assertEquals(message.format({ count: 1, max: 5 }, "de"), "1 Teil von 5");
  assertEquals(message.format({ count: 2, max: 5 }, "de"), "2 Teile von 5");
  assertEquals(message.format({ count: 5, max: 5 }, "de"), "5 Teile von 5");
});

Deno.test("# and number arguments use the given locale's Intl output", () => {
  const message = compileMessage("{n, plural, other {# Zahnräder}} ({n, number})");
  const expected = new Intl.NumberFormat("de").format(12345);
  assertEquals(message.format({ n: 12345 }, "de"), `${expected} Zahnräder (${expected})`);
  assertEquals(
    compileMessage("{n}").format({ n: 1234.5 }, "en"),
    new Intl.NumberFormat("en").format(1234.5),
  );
  assertEquals(
    compileMessage("{n, number, integer}").format({ n: 2.7 }, "en"),
    new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(2.7),
  );
  assertEquals(
    compileMessage("{f, number, percent}").format({ f: 0.42 }, "de"),
    new Intl.NumberFormat("de", { style: "percent" }).format(0.42),
  );
});

Deno.test("dates use the explicit locale and style", () => {
  const date = new Date(Date.UTC(2026, 10, 29, 12));
  for (const style of ["short", "medium", "long"] as const) {
    assertEquals(
      compileMessage(`{d, date, ${style}}`).format({ d: date }, "de"),
      new Intl.DateTimeFormat("de", { dateStyle: style }).format(date),
    );
  }
  assertEquals(
    compileMessage("{d, date, short}").format({ d: date.getTime() }, "en"),
    new Intl.DateTimeFormat("en", { dateStyle: "short" }).format(date),
  );
});

Deno.test("exact cases win over categories; selectordinal uses ordinal rules", () => {
  const message = compileMessage("{n, plural, =0 {none} one {one} other {#}}");
  assertEquals(message.format({ n: 0 }, "en"), "none");
  assertEquals(message.format({ n: 1 }, "en"), "one");
  assertEquals(message.format({ n: 3 }, "en"), "3");
  const ordinal = compileMessage(
    "{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}",
  );
  assertEquals(
    [1, 2, 3, 4, 11, 21].map((n) => ordinal.format({ n }, "en")),
    ["1st", "2nd", "3rd", "4th", "11th", "21st"],
  );
});

Deno.test("select with nesting and # of the outer plural", () => {
  const message = compileMessage(
    "{who, select, toy {{n, plural, one {# toy} other {# toys}}} other {{n, plural, other {# things}}}}",
  );
  assertEquals(message.format({ who: "toy", n: 1 }, "en"), "1 toy");
  assertEquals(message.format({ who: "toy", n: 4 }, "en"), "4 toys");
  assertEquals(message.format({ who: "bird", n: 4 }, "en"), "4 things");
  // As in ICU, # is the number only in the plural's own case bodies; in a nested select it is literal.
  const pound = compileMessage("{n, plural, other {{g, select, a {# A} other {# B}}}}");
  assertEquals(pound.format({ n: 7, g: "a" }, "en"), "# A");
  const direct = compileMessage("{n, plural, other {# {g, select, a {A} other {B}}}}");
  assertEquals(direct.format({ n: 7, g: "a" }, "en"), "7 A");
});

Deno.test("apostrophe quoting", () => {
  assertEquals(compileMessage("It''s {name}").format({ name: "Bo" }, "en"), "It's Bo");
  assertEquals(compileMessage("'{literal}' braces").format(undefined, "en"), "{literal} braces");
  assertEquals(compileMessage("Bo's toy").format(undefined, "en"), "Bo's toy");
  assertEquals(compileMessage("'{a''b}'").format(undefined, "en"), "{a'b}");
  assertEquals(
    compileMessage("{n, plural, other {'#' is #}}").format({ n: 2 }, "en"),
    "# is 2",
  );
  assertEquals(compileMessage("# stays").format(undefined, "en"), "# stays");
});

Deno.test("args lists names and kinds", () => {
  assertEquals(compileMessage(PARTS_EN).args, { count: "plural", max: "string" });
  assertEquals(
    compileMessage(
      "{a, number} {b, date, long} {c, select, x {{d}} other {}} {e, selectordinal, other {}}",
    )
      .args,
    { a: "number", b: "date", c: "select", d: "string", e: "plural" },
  );
  assertEquals(compileMessage("{n} {n, number}").args, { n: "number" });
});

Deno.test("a missing argument renders as {name} and is reported", () => {
  const message = compileMessage("{count, plural, other {# x}} by {who}");
  const missing: string[] = [];
  const text = formatMessageReporting(message, { count: 2 }, "en", (name) => missing.push(name));
  assertEquals(text, "2 x by {who}");
  assertEquals(missing, ["who"]);
  assertEquals(message.format(undefined, "en"), "{count} by {who}");
});

Deno.test("syntax errors are TAE9501 with the offset", () => {
  assertEquals(syntaxError("{count, plural, one {x}}").details.offset, 23);
  assertEquals(syntaxError("{n, plural, offset:1 other {x}}").details.offset, 12);
  assertEquals(syntaxError("unbalanced }").details.offset, 11);
  assertEquals(syntaxError("{open").details.offset, 5);
  assertEquals(syntaxError("{n, currency}").details.offset, 4);
  assertEquals(syntaxError("{n, number, money}").details.offset, 12);
  assertEquals(syntaxError("{d, date}").details.offset, 8);
  assertEquals(syntaxError("{n, plural, lots {x} other {y}}").details.offset, 12);
  assertEquals(syntaxError("{n, select, a {x} a {y} other {z}}").details.offset, 18);
  assertEquals(syntaxError("{n, select, a {x}}").details.offset, 17);
  assertEquals(syntaxError("{9lives}").details.offset, 1);
  assertEquals(syntaxError("'{unterminated").details.offset, 14);
  assertEquals(syntaxError("{}").details.offset, 1);
});

Deno.test("Intl objects are cached per locale inside a compiled message", () => {
  const message = compileMessage("{n, plural, one {# a} other {# b}}");
  assertEquals(message.format({ n: 1 }, "en"), "1 a");
  assertEquals(message.format({ n: 1 }, "de"), "1 a");
  assertEquals(message.format({ n: 2 }, "en"), "2 b");
});
