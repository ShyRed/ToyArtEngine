/**
 * The shared canonical JSON vectors (M06 §12): `schemas/fixtures/canonical-json.json` must equal what
 * `formatDocument` writes for every case, so the fixture the C# server is tested against cannot drift
 * from the TS implementation.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { formatDocument } from "./canonical_json.ts";
import type { DocumentEnvelope } from "./envelope.ts";

/** One case of the fixture: a text case or an error case. */
interface CanonicalJsonCase {
  readonly name: string;
  readonly note: string;
  readonly input?: DocumentEnvelope;
  readonly inputText?: string;
  readonly text?: string;
  readonly error?: string;
}

const fixtureUrl = new URL("../../../../schemas/fixtures/canonical-json.json", import.meta.url);
const fixture = JSON.parse(await Deno.readTextFile(fixtureUrl)) as {
  readonly cases: readonly CanonicalJsonCase[];
};

Deno.test("the fixture covers every case the M06 contract lists", () => {
  const names = fixture.cases.map((testCase) => testCase.name);
  for (
    const required of [
      "head keys and $overrides",
      "non-BMP vs BMP keys",
      "string escapes",
      "numbers",
      "empty containers",
      "nested arrays",
      "1e21 is an unsafe integer",
    ]
  ) {
    assert(names.includes(required), `missing case "${required}"`);
  }
  for (const testCase of fixture.cases) {
    assert(
      (testCase.text === undefined) !== (testCase.error === undefined),
      `case "${testCase.name}" needs exactly one of text and error`,
    );
    // Rejected inputs are JSON text, so every value in the fixture file is a valid document value.
    assertEquals(testCase.input !== undefined, testCase.text !== undefined, testCase.name);
    assertEquals(testCase.inputText !== undefined, testCase.error !== undefined, testCase.name);
  }
});

for (const testCase of fixture.cases) {
  Deno.test(`canonical JSON vector: ${testCase.name}`, () => {
    if (testCase.text !== undefined) {
      assertEquals(formatDocument(testCase.input!), testCase.text);
      // Canonical text is a fixed point.
      assertEquals(formatDocument(JSON.parse(testCase.text)), testCase.text);
      return;
    }
    const input = JSON.parse(testCase.inputText!) as DocumentEnvelope;
    const error = assertThrows(() => formatDocument(input));
    assert(isToyArtError(error), "a ToyArtError");
    assertEquals(error.code, testCase.error);
  });
}

Deno.test("the numbers case keeps -0, 2.0 and the exponent inputs as authored text", async () => {
  const text = await Deno.readTextFile(fixtureUrl);
  for (
    const literal of ['"negativeZero": -0', '"two": 2.0', '"smaller": 1e-7', '\\"big\\": 1e21']
  ) {
    assert(text.includes(literal), `the fixture file lost ${literal}`);
  }
});
