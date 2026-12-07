/**
 * The third `server:smoke` run (M17 contract §17.2, §6, §7.1): the published binary with Kestrel's
 * HTTPS configuration and an admin port.
 *
 * The server starts with three Kestrel endpoints on 127.0.0.1 (HTTP, HTTPS from a self-signed PEM
 * pair that `openssl` writes into the temp directory, and the admin port named in
 * `ToyArt:Admin:Port`) and one Admin API Key. Then:
 *
 * - `/healthz` answers 200 over HTTPS (the slim builder reads `Kestrel:Endpoints:*:Certificate`
 *   under Native AOT because `AddToyArtEngine` calls `UseKestrelHttpsConfiguration`);
 * - `/api/admin/status` answers 200 `AdminStatusDto` with the key on the admin port, 401 without
 *   it, and 404 with it on the ordinary HTTP port (admin routes on the admin port only).
 *
 * `openssl` is on the PATH of the GitHub-hosted Ubuntu and Windows runners and in Git Bash.
 *
 * @module
 */

import {
  baseEnvironment,
  findFreePort,
  randomSigningKey,
  READY_TIMEOUT_MS,
  SIGNING_KEY_VARIABLE,
  waitForHttp,
} from "./smoke_checks.ts";
import { exitedEarly, startServer, stopServer, withOutput } from "./server_process.ts";

/** The header that carries an Admin API Key (M17 §7.1). */
export const ADMIN_KEY_HEADER = "X-ToyArt-Admin-Key";

/** The name of the smoke test's Admin API Key (`[a-z0-9-]{1,40}`). */
export const ADMIN_KEY_NAME = "smoke";

/**
 * The `openssl req` configuration of the test certificate: an end-entity certificate (not a CA, so
 * rustls in Deno's `fetch` accepts it as its own trust anchor) for `127.0.0.1` and `localhost`. The
 * subject comes from the file, so no `-subj` argument meets MSYS path conversion on Windows.
 */
export const OPENSSL_CONFIG = `[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = localhost
[ext]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:127.0.0.1, DNS:localhost
`;

/** Where the PEM pair and its `openssl` configuration live. */
export interface PemPaths {
  readonly config: string;
  readonly certificate: string;
  readonly key: string;
}

/** The PEM pair's paths inside `directory`. */
export function pemPaths(directory: string): PemPaths {
  return {
    config: `${directory}/openssl.cnf`,
    certificate: `${directory}/server.crt`,
    key: `${directory}/server.key`,
  };
}

/** The `openssl` arguments that write a self-signed RSA PEM pair valid for two days. */
export function opensslArguments(paths: PemPaths): string[] {
  return [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "2",
    "-config",
    paths.config,
    "-extensions",
    "ext",
    "-keyout",
    paths.key,
    "-out",
    paths.certificate,
  ];
}

/** A random Admin API Key: base64url of 32 bytes, 43 characters (at least 32 are required). */
export function randomAdminKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** The ports and secrets of one HTTPS and admin run. */
export interface HttpsAdminSetup {
  readonly httpPort: number;
  readonly httpsPort: number;
  readonly adminPort: number;
  readonly pem: PemPaths;
  readonly adminKey: string;
}

/**
 * The environment of the run besides the base environment: three Kestrel endpoints (which replace
 * any `Urls`, also one in an `appsettings.json` next to the binary), the admin port and the key.
 */
export function httpsAdminEnvironment(setup: HttpsAdminSetup): Record<string, string> {
  return {
    Kestrel__Endpoints__Http__Url: `http://127.0.0.1:${setup.httpPort}`,
    Kestrel__Endpoints__Admin__Url: `http://127.0.0.1:${setup.adminPort}`,
    Kestrel__Endpoints__Https__Url: `https://127.0.0.1:${setup.httpsPort}`,
    Kestrel__Endpoints__Https__Certificate__Path: setup.pem.certificate,
    Kestrel__Endpoints__Https__Certificate__KeyPath: setup.pem.key,
    TOYART__ADMIN__PORT: String(setup.adminPort),
    TOYART__ADMIN__APIKEYS__0__NAME: ADMIN_KEY_NAME,
    TOYART__ADMIN__APIKEYS__0__KEY: setup.adminKey,
  };
}

/** True for an `AdminStatusDto` (M17 §7.2): a non-empty `engineVersion` and a numeric `protocolVersion`. */
export function isAdminStatusBody(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const { engineVersion, protocolVersion } = body as {
    engineVersion?: unknown;
    protocolVersion?: unknown;
  };
  return typeof engineVersion === "string" && engineVersion.length > 0 &&
    typeof protocolVersion === "number";
}

/** `count` different free ports (the OS may hand out a port it just closed again). */
export function distinctFreePorts(count: number, next: () => number = findFreePort): number[] {
  const ports = new Set<number>();
  for (let attempt = 0; ports.size < count; attempt++) {
    if (attempt >= count * 10) throw new Error(`found only ${ports.size} of ${count} free ports`);
    ports.add(next());
  }
  return [...ports];
}

/** Runs `openssl` with {@link opensslArguments}; throws with its stderr, or a hint when it is missing. */
async function writePemPair(paths: PemPaths): Promise<void> {
  await Deno.writeTextFile(paths.config, OPENSSL_CONFIG);
  let output: Deno.CommandOutput;
  try {
    output = await new Deno.Command("openssl", {
      args: opensslArguments(paths),
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).output();
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      throw new Error("openssl is not on the PATH; the HTTPS run needs it to write a PEM pair");
    }
    throw error;
  }
  if (!output.success) {
    throw new Error(
      `openssl failed (code ${output.code}): ${new TextDecoder().decode(output.stderr)}`,
    );
  }
}

/** Step 3: `/healthz` over HTTPS and `/api/admin/status` with the key on the admin port only. */
export async function runHttpsAdminSmoke(binary: string): Promise<void> {
  const cwd = await Deno.makeTempDir({ prefix: "toyart-smoke-https-" });
  const pem = pemPaths(cwd);
  await writePemPair(pem);
  const [httpPort, httpsPort, adminPort] = distinctFreePorts(3);
  const setup: HttpsAdminSetup = {
    httpPort,
    httpsPort,
    adminPort,
    pem,
    adminKey: randomAdminKey(),
  };
  const env = {
    ...baseEnvironment(Deno.env.toObject()),
    [SIGNING_KEY_VARIABLE]: randomSigningKey(),
    ...httpsAdminEnvironment(setup),
  };
  const client = Deno.createHttpClient({ caCerts: [await Deno.readTextFile(pem.certificate)] });
  const server = startServer(binary, cwd, env, []);
  try {
    const httpsFetch = ((input, init) =>
      fetch(input, { ...init, client } as RequestInit)) as typeof fetch;
    await Promise.race([
      waitForHttp(`https://127.0.0.1:${setup.httpsPort}/healthz`, async (response) => {
        await response.body?.cancel();
        return response.status === 200;
      }, { timeoutMs: READY_TIMEOUT_MS, fetch: httpsFetch }),
      exitedEarly(server),
    ]);
    await checkAdminStatus(setup);
  } catch (error) {
    throw withOutput(error, server);
  } finally {
    await stopServer(server);
    client.close();
    await Deno.remove(cwd, { recursive: true }).catch(() => {});
  }
}

/** 200 with the key on the admin port, 401 without it, 404 with it on the HTTP port. */
async function checkAdminStatus(setup: HttpsAdminSetup): Promise<void> {
  const keyed = { [ADMIN_KEY_HEADER]: setup.adminKey };
  const adminUrl = `http://127.0.0.1:${setup.adminPort}/api/admin/status`;
  const withKey = await fetch(adminUrl, { headers: keyed });
  const text = await withKey.text();
  const body = (() => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  if (withKey.status !== 200 || !isAdminStatusBody(body)) {
    throw new Error(`GET ${adminUrl} with the Admin API Key answered ${withKey.status}: ${text}`);
  }
  const anonymous = await fetch(adminUrl);
  await anonymous.body?.cancel();
  if (anonymous.status !== 401) {
    throw new Error(`GET ${adminUrl} without a key answered ${anonymous.status}, not 401`);
  }
  const publicUrl = `http://127.0.0.1:${setup.httpPort}/api/admin/status`;
  const onPublicPort = await fetch(publicUrl, { headers: keyed });
  await onPublicPort.body?.cancel();
  if (onPublicPort.status !== 404) {
    throw new Error(`GET ${publicUrl} with the key answered ${onPublicPort.status}, not 404`);
  }
}
