/**
 * The pure parts of `deno task server:smoke` (`aot_smoke.ts`, M06 contract §16.4): argument
 * parsing, the free-port probe, HTTP polling, the signing key, the environment of the runs and the
 * checks of `/readyz` and the security headers. Kept apart from the process runs so
 * `aot_smoke_test.ts` tests them with fakes (`deno task test` has no network permission).
 *
 * @module
 */

/** How long the negative run may take before it counts as "did not fail". */
export const NEGATIVE_TIMEOUT_MS = 20_000;
/** How long the positive run may take to answer `/healthz` and `/readyz`. */
export const READY_TIMEOUT_MS = 30_000;
/** The startup error a Production server without a signing key must report. */
export const MISSING_SIGNING_KEY = "TAE8501";
/** Environment variable of the signing key (SEC-10). */
export const SIGNING_KEY_VARIABLE = "TOYART__AUTH__SIGNINGKEY";

/** The parsed command line of the smoke test. */
export interface SmokeArguments {
  /** Path of the published DevHost executable. */
  readonly binary: string;
}

/** Parses `<binary>`; throws a usage error for a missing binary, an unknown flag or extra arguments. */
export function parseSmokeArguments(args: readonly string[]): SmokeArguments {
  const usage = "usage: deno task server:smoke <path of the published DevHost binary>";
  const flags = args.filter((arg) => arg.startsWith("-"));
  if (flags.length > 0) throw new Error(`unknown option ${flags[0]}; ${usage}`);
  if (args.length !== 1 || args[0].trim() === "") throw new Error(usage);
  return { binary: args[0] };
}

/** The part of `Deno.listen` the port probe uses (tests pass a fake). */
export type ListenFunction = (options: { hostname: string; port: number }) => {
  readonly addr: Deno.Addr;
  close(): void;
};

/** A TCP port on 127.0.0.1 that was free a moment ago (the OS picks it; the listener is closed). */
export function findFreePort(listen: ListenFunction = Deno.listen): number {
  const listener = listen({ hostname: "127.0.0.1", port: 0 });
  try {
    const addr = listener.addr;
    if (addr.transport !== "tcp" || addr.port <= 0) {
      throw new Error(`the port probe got no TCP port (${JSON.stringify(addr)})`);
    }
    return addr.port;
  } finally {
    listener.close();
  }
}

/** A random base64 HMAC key of 32 bytes, as `openssl rand -base64 32` prints one. */
export function randomSigningKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes));
}

/** The security headers every served `index.html` carries (SEC-09); one problem per missing one. */
export function securityHeaderProblems(headers: Headers): string[] {
  const problems: string[] = [];
  const csp = headers.get("content-security-policy");
  if (csp === null || !csp.includes("default-src 'self'")) {
    problems.push(`Content-Security-Policy is ${JSON.stringify(csp)}`);
  }
  if (headers.get("x-content-type-options") !== "nosniff") {
    problems.push(
      `X-Content-Type-Options is ${JSON.stringify(headers.get("x-content-type-options"))}`,
    );
  }
  if (headers.get("referrer-policy") === null) problems.push("Referrer-Policy is missing");
  return problems;
}

/** True for a `/readyz` body that is ready with a ready `database` check (§7). */
export function isReadyBody(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const { status, checks } = body as { status?: unknown; checks?: unknown };
  return status === "ready" && Array.isArray(checks) &&
    checks.some((check) => check?.name === "database" && check?.ready === true);
}

/** What {@link waitForHttp} needs (tests pass fakes). */
export interface WaitOptions {
  readonly timeoutMs: number;
  readonly intervalMs?: number;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Polls `url` until `accept(response)` resolves true; returns that response's status. Network
 * errors count as "not yet". Throws with the last status or error after `timeoutMs`.
 */
export async function waitForHttp(
  url: string,
  accept: (response: Response) => Promise<boolean>,
  options: WaitOptions,
): Promise<number> {
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? delay;
  const now = options.now ?? Date.now;
  const deadline = now() + options.timeoutMs;
  let last = "no answer";
  while (true) {
    try {
      const response = await fetchFn(url);
      if (await accept(response)) return response.status;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (now() >= deadline) {
      throw new Error(`${url} was not ready within ${options.timeoutMs} ms (last: ${last})`);
    }
    await sleep(options.intervalMs ?? 250);
  }
}

/**
 * The parent environment without any signing key (case-insensitive) or ASP.NET environment, so a
 * key set on the runner cannot make the negative run pass by accident.
 */
export function baseEnvironment(parent: Record<string, string>): Record<string, string> {
  const dropped = [SIGNING_KEY_VARIABLE.toLowerCase(), "toyart:auth:signingkey"];
  return Object.fromEntries(
    Object.entries(parent).filter(([name]) =>
      !dropped.includes(name.toLowerCase()) &&
      name.toUpperCase() !== "ASPNETCORE_ENVIRONMENT" &&
      name.toUpperCase() !== "DOTNET_ENVIRONMENT"
    ),
  );
}
