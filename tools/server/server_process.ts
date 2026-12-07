/**
 * The published server as a child process for the `server:smoke` runs (`aot_smoke.ts`,
 * `https_admin_smoke.ts`): start it with an exact environment, collect its output, stop it.
 *
 * @module
 */

/** A started server process with its output collected as text. */
export interface RunningServer {
  readonly process: Deno.ChildProcess;
  readonly stdout: string[];
  readonly stderr: string[];
  /** Resolves once both output streams ended. */
  readonly drained: Promise<unknown>;
}

async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) into.push(decoder.decode(chunk, { stream: true }));
}

/** Starts `binary` in `cwd` with exactly `env` (cleared parent environment) and `args`. */
export function startServer(
  binary: string,
  cwd: string,
  env: Record<string, string>,
  args: readonly string[],
): RunningServer {
  const process = new Deno.Command(binary, {
    args: [...args],
    cwd,
    env,
    clearEnv: true,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const stdout: string[] = [];
  const stderr: string[] = [];
  const drained = Promise.all([collect(process.stdout, stdout), collect(process.stderr, stderr)]);
  return { process, stdout, stderr, drained };
}

/** Stops the process (if it still runs) and waits for it and its output. */
export async function stopServer(server: RunningServer): Promise<void> {
  try {
    server.process.kill("SIGTERM");
  } catch {
    // already exited
  }
  await server.process.status;
  await server.drained.catch(() => {});
}

/** The collected output for an error message. */
export function outputOf(server: RunningServer): string {
  return `\n--- stdout ---\n${server.stdout.join("")}\n--- stderr ---\n${server.stderr.join("")}`;
}

/** A promise that rejects with the output once the server exits; never resolves. */
export function exitedEarly(server: RunningServer): Promise<never> {
  const exited = server.process.status.then((status): never => {
    throw new Error(`the server exited early (code ${status.code})${outputOf(server)}`);
  });
  exited.catch(() => {}); // observed through a race by the caller
  return exited;
}

/** Rethrows `error` with the server output appended, unless it already carries it. */
export function withOutput(error: unknown, server: RunningServer): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(message.includes("--- stdout ---") ? message : message + outputOf(server));
}
