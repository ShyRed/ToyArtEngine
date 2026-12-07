/**
 * `template:smoke --mode docker` (SRV-23, M17 contract §14.3, CI job `template-docker`): builds
 * the generated Game's image from its own `Dockerfile`, checks its size (at most
 * {@link DOCKER_IMAGE_LIMIT_BYTES}, TAE9715), runs it on a new volume (`/healthz`, `/readyz`,
 * register an Account), replaces the container on the same volume and signs in with the same
 * Account, so the data survived. Without a Docker engine it fails with TAE9716.
 *
 * The pure helpers (names, arguments, size parsing) are exported for
 * `template_smoke_docker_test.ts`; {@link DockerSmoke} runs the `docker` commands.
 *
 * @module
 */

import { findFreePort, randomSigningKey, waitForHttp } from "../server/smoke_checks.ts";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** The largest image the smoke test accepts, in bytes (M17 §14.3, ADR 0114). */
export const DOCKER_IMAGE_LIMIT_BYTES = 100_000_000;
/** `/healthz` must answer this soon after `docker run`. */
export const DOCKER_HEALTH_TIMEOUT_MS = 60_000;

/** The names of everything one docker smoke run creates (and removes again). */
export interface DockerSmokeNames {
  readonly image: string;
  readonly volume: string;
  /** The first container; the replacement gets {@link DockerSmokeNames.secondContainer}. */
  readonly firstContainer: string;
  readonly secondContainer: string;
}

/** Names for run `id` (lower-case letters and digits): `toyart-smoke-<id>` and suffixes. */
export function dockerSmokeNames(id: string): DockerSmokeNames {
  const base = `toyart-smoke-${id}`;
  return {
    image: base,
    volume: `${base}-data`,
    firstContainer: `${base}-1`,
    secondContainer: `${base}-2`,
  };
}

/** A random run id of 8 lower-case hex digits (valid in image, volume and container names). */
export function randomRunId(): string {
  return [...crypto.getRandomValues(new Uint8Array(4))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What one container gets. */
export interface DockerRunOptions {
  readonly container: string;
  readonly image: string;
  readonly volume: string;
  /** Host port on 127.0.0.1 mapped to the container's 8080. */
  readonly hostPort: number;
  readonly signingKey: string;
}

/** The `docker run` arguments of a detached Game container (§14.3 step 3). */
export function dockerRunArguments(options: DockerRunOptions): string[] {
  return [
    "run",
    "-d",
    "--name",
    options.container,
    "-p",
    `127.0.0.1:${options.hostPort}:8080`,
    "-v",
    `${options.volume}:/data`,
    "-e",
    `TOYART__AUTH__SIGNINGKEY=${options.signingKey}`,
    options.image,
  ];
}

/** The image size from `docker image inspect --format {{.Size}}` output; throws when unreadable. */
export function parseImageSize(output: string): number {
  const text = output.trim();
  if (!/^\d+$/.test(text)) throw new Error(`docker image inspect printed ${JSON.stringify(text)}`);
  return Number(text);
}

/** TAE9715 when `bytes` is over the limit, else null. */
export function imageSizeError(image: string, bytes: number): Error | null {
  return bytes > DOCKER_IMAGE_LIMIT_BYTES
    ? toolchainErrors.dockerImageTooLarge({ image, bytes, limitBytes: DOCKER_IMAGE_LIMIT_BYTES })
    : null;
}

/** A random Account for the register and sign-in checks (passes the username and password rules). */
export function randomAccount(): { username: string; password: string } {
  const hex = (bytes: number) =>
    [...crypto.getRandomValues(new Uint8Array(bytes))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { username: `smoke-${hex(4)}`, password: `Pw-${hex(16)}` };
}

/** What {@link DockerSmoke} needs from the smoke test. */
export interface DockerSmokeOptions {
  /** Absolute path of `docker`, or null when it is not on PATH (TAE9716). */
  readonly docker: string | null;
  /** The generated Game folder: the build context. */
  readonly game: string;
  /** The environment the commands run with. */
  readonly env: Record<string, string>;
  /** Keep the image and the volume after the run (`--keep`). */
  readonly keep: boolean;
}

/** Runs the docker steps of one smoke run and cleans up after them. */
export class DockerSmoke {
  readonly names: DockerSmokeNames = dockerSmokeNames(randomRunId());
  readonly #options: DockerSmokeOptions;
  readonly #account = randomAccount();
  readonly #signingKey = randomSigningKey();
  #volumeCreated = false;

  constructor(options: DockerSmokeOptions) {
    this.#options = options;
  }

  /** Runs `docker args`; returns its exit code and output (printed unless `quiet`). */
  async #docker(args: readonly string[], quiet = false): Promise<{ code: number; output: string }> {
    const docker = this.#options.docker;
    if (docker === null) throw toolchainErrors.dockerNotFound({ command: "docker" });
    if (!quiet) console.log(`$ docker ${args.join(" ")}`);
    const result = await new Deno.Command(docker, {
      args: [...args],
      cwd: this.#options.game,
      env: this.#options.env,
      clearEnv: true,
      stdin: "null",
      stdout: quiet ? "piped" : "inherit",
      stderr: quiet ? "piped" : "inherit",
    }).output();
    const decoder = new TextDecoder();
    const output = quiet ? decoder.decode(result.stdout) + decoder.decode(result.stderr) : "";
    return { code: result.code, output };
  }

  async #dockerOk(args: readonly string[], quiet = false): Promise<string> {
    const result = await this.#docker(args, quiet);
    if (result.code !== 0) {
      throw new Error(`docker ${args.join(" ")} exited with ${result.code}\n${result.output}`);
    }
    return result.output;
  }

  /** §14.3 step 2: `docker build`, then the size check (TAE9715). Checks the engine first (TAE9716). */
  async build(): Promise<void> {
    const engine = await this.#docker(["version", "--format", "{{.Server.Version}}"], true);
    if (engine.code !== 0) throw toolchainErrors.dockerNotFound({ command: "docker" });
    await this.#dockerOk(["build", "-t", this.names.image, "."]);
    const size = parseImageSize(
      await this.#dockerOk(["image", "inspect", "--format", "{{.Size}}", this.names.image], true),
    );
    console.log(`template:smoke: image ${this.names.image} is ${size} bytes`);
    const error = imageSizeError(this.names.image, size);
    if (error !== null) throw error;
  }

  /** §14.3 steps 3–4: a new volume, a container, `/healthz`, `/readyz`, register → 201. */
  async run(): Promise<void> {
    await this.#dockerOk(["volume", "create", this.names.volume]);
    this.#volumeCreated = true;
    const origin = await this.#start(this.names.firstContainer);
    await this.#waitReady(origin);
    await this.#expectAuth(origin, "/api/auth/register", 201, {
      username: this.#account.username,
      password: this.#account.password,
    });
    console.log("template:smoke: the container answered /healthz and /readyz and registered");
  }

  /** §14.3 step 5: replace the container on the same volume and sign in → 200. */
  async restart(): Promise<void> {
    await this.#dockerOk(["rm", "-f", this.names.firstContainer]);
    const origin = await this.#start(this.names.secondContainer);
    await this.#expectAuth(origin, "/api/auth/login", 200, {
      provider: "password",
      username: this.#account.username,
      password: this.#account.password,
    });
    console.log("template:smoke: the replacement container signed in with the same Account");
  }

  /** §14.3 step 6: removes the containers, and unless `--keep` the volume and the image. */
  async cleanup(): Promise<void> {
    for (const container of [this.names.firstContainer, this.names.secondContainer]) {
      await this.#docker(["rm", "-f", container], true).catch(() => {});
    }
    if (this.#options.keep) {
      console.log(`template:smoke: kept image ${this.names.image} and volume ${this.names.volume}`);
      return;
    }
    if (this.#volumeCreated) {
      await this.#docker(["volume", "rm", "-f", this.names.volume], true).catch(() => {});
    }
    await this.#docker(["image", "rm", "-f", this.names.image], true).catch(() => {});
  }

  /** Starts `container` on a free host port and waits for `/healthz`; returns its origin. */
  async #start(container: string): Promise<string> {
    const hostPort = findFreePort();
    await this.#dockerOk(
      dockerRunArguments({
        container,
        image: this.names.image,
        volume: this.names.volume,
        hostPort,
        signingKey: this.#signingKey,
      }),
      true,
    );
    const origin = `http://127.0.0.1:${hostPort}`;
    try {
      await waitForHttp(`${origin}/healthz`, async (response) => {
        await response.body?.cancel();
        return response.status === 200;
      }, { timeoutMs: DOCKER_HEALTH_TIMEOUT_MS, intervalMs: 500 });
    } catch (error) {
      const logs = await this.#docker(["logs", container], true);
      throw new Error(
        `${error instanceof Error ? error.message : error}\n--- ${container} ---\n${logs.output}`,
      );
    }
    return origin;
  }

  async #waitReady(origin: string): Promise<void> {
    await waitForHttp(`${origin}/readyz`, async (response) => {
      await response.body?.cancel();
      return response.status === 200;
    }, { timeoutMs: DOCKER_HEALTH_TIMEOUT_MS, intervalMs: 500 });
  }

  async #expectAuth(origin: string, path: string, status: number, body: object): Promise<void> {
    const response = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (response.status !== status) {
      throw new Error(`POST ${path} answered ${response.status}, expected ${status}: ${text}`);
    }
  }
}
