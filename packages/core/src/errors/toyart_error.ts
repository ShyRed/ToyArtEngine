/**
 * The one error type every engine package throws and logs (DEV-12).
 *
 * @module
 */

/** An engine error code: `TAE` plus 4 digits; the first digit is the owning package (docs/errors.md). */
export type ErrorCode = `TAE${number}`;

/** One validation problem. Validation always collects all of them. */
export interface ValidationProblem {
  /** "entities[3].mesh.size.x" */
  readonly path: string;
  /** Includes a did-you-mean hint where one exists. */
  readonly message: string;
  readonly expected?: string;
  readonly received?: string;
}

/** Everything a {@link ToyArtError} is built from. Catalogs build it through `defineErrors`. */
export interface ToyArtErrorInit {
  readonly code: ErrorCode;
  readonly title: string;
  readonly what: string;
  readonly why: string;
  readonly fix: string;
  /** Defaults to `docs/errors.md#<code in lower case>`. */
  readonly docs?: string;
  /** JSON-serializable parameters (automation, logs). Default `{}`. */
  readonly details?: Readonly<Record<string, unknown>>;
  /** Default `[]`. */
  readonly problems?: readonly ValidationProblem[];
  /** The underlying error, if this one wraps another (TAE1107). */
  readonly cause?: unknown;
}

/** The docs anchor of a code: `docs/errors.md#tae1001`. */
export function docsLinkFor(code: ErrorCode): string {
  return `docs/errors.md#${code.toLowerCase()}`;
}

/**
 * Every engine error. message =
 *   "<code> <title>: <what>\nWhy: <why>\nFix: <fix>\nDocs: <docs>"  (+ "\nProblems:\n- <path>: <message>" lines)
 */
export class ToyArtError extends Error {
  readonly code: ErrorCode;
  readonly title: string;
  readonly what: string;
  readonly why: string;
  readonly fix: string;
  /** "docs/errors.md#tae1001" */
  readonly docs: string;
  /** JSON-serializable parameters (automation, logs). */
  readonly details: Readonly<Record<string, unknown>>;
  readonly problems: readonly ValidationProblem[];

  constructor(init: ToyArtErrorInit) {
    const docs = init.docs ?? docsLinkFor(init.code);
    const problems = init.problems ?? [];
    super(
      formatMessage(init, docs, problems),
      init.cause === undefined ? undefined : {
        cause: init.cause,
      },
    );
    this.name = "ToyArtError";
    this.code = init.code;
    this.title = init.title;
    this.what = init.what;
    this.why = init.why;
    this.fix = init.fix;
    this.docs = docs;
    this.details = init.details ?? {};
    this.problems = problems;
  }
}

/** Type guard, optionally for one code. */
export function isToyArtError(error: unknown, code?: ErrorCode): error is ToyArtError {
  return error instanceof ToyArtError && (code === undefined || error.code === code);
}

function formatMessage(
  init: ToyArtErrorInit,
  docs: string,
  problems: readonly ValidationProblem[],
): string {
  const lines = [
    `${init.code} ${init.title}: ${init.what}`,
    `Why: ${init.why}`,
    `Fix: ${init.fix}`,
    `Docs: ${docs}`,
  ];
  if (problems.length > 0) {
    lines.push("Problems:");
    for (const problem of problems) {
      lines.push(`- ${problem.path}: ${problem.message}`);
    }
  }
  return lines.join("\n");
}
