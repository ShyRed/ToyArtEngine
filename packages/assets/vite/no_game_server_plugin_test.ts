/**
 * `toyartNoGameServerPlugin` (M06 §13.3, S9): Vite alone answers the session restore with 204 and
 * passes every other request on.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  answerWithoutGameServer,
  type NoGameServerResponse,
  toyartNoGameServerPlugin,
} from "./no_game_server_plugin.ts";

function fakeResponse(): NoGameServerResponse & {
  headers: Record<string, string>;
  ended: boolean;
} {
  return {
    statusCode: 200,
    headers: {},
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end() {
      this.ended = true;
    },
  };
}

Deno.test("POST /api/auth/refresh is answered 204 no-store: no session without a Game server", () => {
  const response = fakeResponse();
  let passed = false;
  answerWithoutGameServer(
    { method: "POST", url: "/api/auth/refresh" },
    response,
    () => passed = true,
  );
  assertEquals([response.statusCode, response.headers["Cache-Control"], response.ended, passed], [
    204,
    "no-store",
    true,
    false,
  ]);
});

Deno.test("every other request goes to next", () => {
  for (
    const request of [
      { method: "GET", url: "/api/auth/refresh" },
      { method: "POST", url: "/api/auth/login" },
      { method: "POST", url: "/api/auth/refresh/x" },
      { method: "GET", url: "/" },
    ]
  ) {
    const response = fakeResponse();
    let passed = false;
    answerWithoutGameServer(request, response, () => passed = true);
    assertEquals([passed, response.ended], [true, false], JSON.stringify(request));
  }
});

Deno.test("the plugin installs the middleware in dev and preview", () => {
  const plugin = toyartNoGameServerPlugin();
  assertEquals(plugin.name, "toyart-no-game-server");
  assertEquals(typeof plugin.configureServer, "function");
  assertEquals(typeof plugin.configurePreviewServer, "function");
});
