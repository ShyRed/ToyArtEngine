/**
 * The pure parts of the HTTPS and admin port run of `server:smoke` (M17 contract §17.2): the
 * `openssl` call, the Kestrel and admin environment, the Admin API Key, the status body check and
 * the port picking. The real binary runs in the CI `aot` job.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  ADMIN_KEY_NAME,
  distinctFreePorts,
  httpsAdminEnvironment,
  isAdminStatusBody,
  OPENSSL_CONFIG,
  opensslArguments,
  pemPaths,
  randomAdminKey,
} from "./https_admin_smoke.ts";

Deno.test("opensslArguments writes an unencrypted self-signed PEM pair from the config file", () => {
  const paths = pemPaths("/tmp/smoke");
  assertEquals(paths, {
    config: "/tmp/smoke/openssl.cnf",
    certificate: "/tmp/smoke/server.crt",
    key: "/tmp/smoke/server.key",
  });
  const args = opensslArguments(paths);
  assertEquals(args.slice(0, 5), ["req", "-x509", "-newkey", "rsa:2048", "-nodes"]);
  assertEquals(args[args.indexOf("-config") + 1], paths.config);
  assertEquals(args[args.indexOf("-keyout") + 1], paths.key);
  assertEquals(args[args.indexOf("-out") + 1], paths.certificate);
  assert(!args.includes("-subj"), "the subject comes from the config (no MSYS path conversion)");
});

Deno.test("the openssl config makes an end-entity certificate for 127.0.0.1 and localhost", () => {
  assert(OPENSSL_CONFIG.includes("CA:FALSE"));
  assert(OPENSSL_CONFIG.includes("subjectAltName = IP:127.0.0.1, DNS:localhost"));
  assert(OPENSSL_CONFIG.includes("prompt = no"));
});

Deno.test("httpsAdminEnvironment names three Kestrel endpoints, the admin port and one key", () => {
  const env = httpsAdminEnvironment({
    httpPort: 5000,
    httpsPort: 5001,
    adminPort: 5002,
    pem: pemPaths("/tmp/smoke"),
    adminKey: "k".repeat(43),
  });
  assertEquals(env, {
    Kestrel__Endpoints__Http__Url: "http://127.0.0.1:5000",
    Kestrel__Endpoints__Admin__Url: "http://127.0.0.1:5002",
    Kestrel__Endpoints__Https__Url: "https://127.0.0.1:5001",
    Kestrel__Endpoints__Https__Certificate__Path: "/tmp/smoke/server.crt",
    Kestrel__Endpoints__Https__Certificate__KeyPath: "/tmp/smoke/server.key",
    TOYART__ADMIN__PORT: "5002",
    TOYART__ADMIN__APIKEYS__0__NAME: ADMIN_KEY_NAME,
    TOYART__ADMIN__APIKEYS__0__KEY: "k".repeat(43),
  });
  assert(/^[a-z0-9-]{1,40}$/.test(ADMIN_KEY_NAME));
});

Deno.test("randomAdminKey is 43 base64url characters and differs per call", () => {
  const key = randomAdminKey();
  assertEquals(key.length, 43);
  assert(/^[A-Za-z0-9_-]+$/.test(key));
  assert(key !== randomAdminKey());
});

Deno.test("isAdminStatusBody needs an engine version and a protocol version", () => {
  assert(isAdminStatusBody({ engineVersion: "0.1.0", protocolVersion: 6, rooms: 0 }));
  assert(!isAdminStatusBody({ engineVersion: "", protocolVersion: 6 }));
  assert(!isAdminStatusBody({ engineVersion: "0.1.0" }));
  assert(!isAdminStatusBody({ code: "TAE8505" }));
  assert(!isAdminStatusBody(null));
});

Deno.test("distinctFreePorts skips a port the OS hands out twice", () => {
  const answers = [5000, 5000, 5001, 5002];
  assertEquals(distinctFreePorts(3, () => answers.shift()!), [5000, 5001, 5002]);
  assertThrows(() => distinctFreePorts(2, () => 5000), Error, "found only 1 of 2 free ports");
});
