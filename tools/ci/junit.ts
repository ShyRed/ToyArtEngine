/**
 * The JUnit report of `deno test --junit-path` (the e2e runner writes one per run, ADR 0130): the
 * test cases with their file, line and failure. A failed step is its own case named
 * `parent > step`; its parent case fails with "N test step(s) failed".
 *
 * @module
 */

/** One `<testcase>` of a JUnit report. */
export interface JunitCase {
  /** The test name; a step is `parent > step`. */
  readonly name: string;
  /** The test file as `deno test` names it (`./apps/sandbox/e2e/x.e2e.ts`). */
  readonly file: string;
  readonly line: number | null;
  /** Seconds the case took. */
  readonly seconds: number;
  /** The failure text (message and stack), or null for a passed case. */
  readonly failure: string | null;
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&amp;": "&",
};

/** XML text with the five predefined entities and numeric references resolved. */
export function unescapeXml(text: string): string {
  return text.replace(/&(?:lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (entity) => {
    if (entity.startsWith("&#x")) return String.fromCodePoint(parseInt(entity.slice(3, -1), 16));
    if (entity.startsWith("&#")) return String.fromCodePoint(parseInt(entity.slice(2, -1), 10));
    return ENTITIES[entity];
  });
}

/** The value of attribute `name` in a tag's attribute text, unescaped; undefined when absent. */
function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes);
  return match === null ? undefined : unescapeXml(match[1]);
}

/** Every test case of a `deno test` JUnit report, in report order. */
export function parseJunit(xml: string): JunitCase[] {
  const cases: JunitCase[] = [];
  const testcase = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const match of xml.matchAll(testcase)) {
    const attributes = match[1];
    const body = match[3] ?? "";
    const failure = /<(failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/.exec(body);
    const line = attribute(attributes, "line");
    cases.push({
      name: attribute(attributes, "name") ?? "",
      file: attribute(attributes, "classname") ?? "",
      line: line === undefined ? null : Number(line),
      seconds: Number(attribute(attributes, "time") ?? 0),
      failure: failure === null
        ? null
        : unescapeXml(failure[3] ?? "").trim() || attribute(failure[2], "message") || "failed",
    });
  }
  return cases;
}

/** The top-level test a case belongs to: the name before the first ` > ` (a step's parent). */
export function topLevelName(name: string): string {
  const step = name.indexOf(" > ");
  return step === -1 ? name : name.slice(0, step);
}

/**
 * The failed cases worth reporting: every failed step, and a failed top-level test only when none
 * of its steps failed (its own failure then only says "N test steps failed").
 */
export function reportableFailures(cases: readonly JunitCase[]): JunitCase[] {
  const failed = cases.filter((entry) => entry.failure !== null);
  const parentsWithFailedSteps = new Set(
    failed.filter((entry) => entry.name.includes(" > ")).map((entry) =>
      `${entry.file}\n${topLevelName(entry.name)}`
    ),
  );
  return failed.filter((entry) =>
    entry.name.includes(" > ") || !parentsWithFailedSteps.has(`${entry.file}\n${entry.name}`)
  );
}

/** The first line of a failure text that says what went wrong (skips blank lines). */
export function firstFailureLine(failure: string): string {
  return failure.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? failure;
}
