/**
 * The `deno test --junit-path` reader of the CI failure report (ADR 0130), against a report in the
 * shape Deno 2.9 writes: a failed test, a passed one, and a test whose step failed.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  firstFailureLine,
  parseJunit,
  reportableFailures,
  topLevelName,
  unescapeXml,
} from "./junit.ts";

/** A report as `deno test --junit-path` writes it (trimmed stacks). */
export const DENO_JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="deno test" tests="5" failures="3" errors="0" time="0.005">
    <testsuite name="./apps/sandbox/e2e/probe.e2e.ts" tests="5" disabled="0" errors="0" failures="3">
        <testcase name="passes" classname="./apps/sandbox/e2e/probe.e2e.ts" time="0.000" line="1" col="6">
        </testcase>
        <testcase name="fails" classname="./apps/sandbox/e2e/probe.e2e.ts" time="1.500" line="2" col="6">
            <failure message="Uncaught Error: boom
second line">Error: boom &lt;b&gt; &amp; &quot;q&quot;
second line
    at file:///repo/apps/sandbox/e2e/probe.e2e.ts:2:34</failure>
        </testcase>
        <testcase name="steps" classname="./apps/sandbox/e2e/probe.e2e.ts" time="0.001" line="3" col="6">
            <failure message="1 test step failed">1 test step failed.</failure>
        </testcase>
        <testcase name="steps &gt; good step" classname="./apps/sandbox/e2e/probe.e2e.ts" time="0.000" line="4" col="11">
        </testcase>
        <testcase name="steps &gt; bad step" classname="./apps/sandbox/e2e/probe.e2e.ts" time="0.000" line="5" col="11">
            <failure message="Uncaught Error: step boom">Error: step boom</failure>
        </testcase>
    </testsuite>
</testsuites>
`;

Deno.test("parseJunit reads names, files, lines, times and failure texts", () => {
  const cases = parseJunit(DENO_JUNIT);
  assertEquals(cases.map((entry) => entry.name), [
    "passes",
    "fails",
    "steps",
    "steps > good step",
    "steps > bad step",
  ]);
  assertEquals(cases[0].failure, null);
  assertEquals(cases[1].file, "./apps/sandbox/e2e/probe.e2e.ts");
  assertEquals(cases[1].line, 2);
  assertEquals(cases[1].seconds, 1.5);
  assertEquals(firstFailureLine(cases[1].failure ?? ""), 'Error: boom <b> & "q"');
});

Deno.test("reportableFailures keeps failed steps and drops their 'N test steps failed' parent", () => {
  assertEquals(reportableFailures(parseJunit(DENO_JUNIT)).map((entry) => entry.name), [
    "fails",
    "steps > bad step",
  ]);
});

Deno.test("topLevelName and unescapeXml", () => {
  assertEquals(topLevelName("a > b > c"), "a");
  assertEquals(topLevelName("plain"), "plain");
  assertEquals(unescapeXml("&#65;&#x42;&lt;&amp;lt;"), "AB<&lt;");
});
