/**
 * `template_smoke_docker.ts`: names, `docker run` arguments, the size check (TAE9715), the
 * random Account and TAE9716 without docker (M17 §14.3). No Docker engine needed.
 *
 * @module
 */

import { assert, assertEquals, assertMatch, assertRejects, assertThrows } from "@std/assert";
import {
  DOCKER_IMAGE_LIMIT_BYTES,
  dockerRunArguments,
  DockerSmoke,
  dockerSmokeNames,
  imageSizeError,
  parseImageSize,
  randomAccount,
  randomRunId,
} from "./template_smoke_docker.ts";

Deno.test("dockerSmokeNames derives image, volume and container names from the run id", () => {
  assertEquals(dockerSmokeNames("ab12cd34"), {
    image: "toyart-smoke-ab12cd34",
    volume: "toyart-smoke-ab12cd34-data",
    firstContainer: "toyart-smoke-ab12cd34-1",
    secondContainer: "toyart-smoke-ab12cd34-2",
  });
  assertMatch(randomRunId(), /^[0-9a-f]{8}$/);
});

Deno.test("dockerRunArguments maps 8080 to a loopback port, mounts /data and sets the key", () => {
  assertEquals(
    dockerRunArguments({
      container: "c",
      image: "i",
      volume: "v",
      hostPort: 49152,
      signingKey: "a2V5",
    }),
    [
      "run",
      "-d",
      "--name",
      "c",
      "-p",
      "127.0.0.1:49152:8080",
      "-v",
      "v:/data",
      "-e",
      "TOYART__AUTH__SIGNINGKEY=a2V5",
      "i",
    ],
  );
});

Deno.test("parseImageSize reads docker image inspect output", () => {
  assertEquals(parseImageSize("87654321\n"), 87_654_321);
  assertThrows(() => parseImageSize("Error: No such image"), Error, "docker image inspect");
  assertThrows(() => parseImageSize(""), Error);
});

Deno.test("imageSizeError is TAE9715 only over 100,000,000 bytes", () => {
  assertEquals(DOCKER_IMAGE_LIMIT_BYTES, 100_000_000);
  assertEquals(imageSizeError("img", DOCKER_IMAGE_LIMIT_BYTES), null);
  const error = imageSizeError("img", DOCKER_IMAGE_LIMIT_BYTES + 1);
  assert(error !== null);
  assertMatch(error.message, /^TAE9715 .*100000001 bytes/);
});

Deno.test("randomAccount passes the username rule and is long enough", () => {
  const account = randomAccount();
  assertMatch(account.username, /^[a-z0-9][a-z0-9._-]{2,31}$/);
  assert(account.password.length >= 32);
  assert(randomAccount().username !== account.username);
});

Deno.test("DockerSmoke without docker on PATH fails with TAE9716", async () => {
  const smoke = new DockerSmoke({ docker: null, game: ".", env: {}, keep: false });
  await assertRejects(() => smoke.build(), Error, "TAE9716");
});
