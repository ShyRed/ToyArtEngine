/**
 * Invite links (M10 contract §11.3), Game error texts (§13.2), Room Level keys (§11.2) and the raw
 * Game Action codec of `__toyart.room.callAction` (§13.5).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { CLIENT_DECODE_LIMITS, MessagePackReader, MessagePackWriter } from "@toyart/net";
import { defineLevel } from "@toyart/world";
import { copyMessagePackValue, fromBase64, toBase64 } from "../automation_raw_action.ts";
import { engineFallbackText, fillPlaceholders, localizeGameError } from "./engine_strings.ts";
import { fragmentWithoutJoin, inviteLinkOf, removeJoinFromPageFragment } from "./invite_link.ts";
import { resolveRoomLevel } from "./room_level_flow.ts";

Deno.test("inviteLinkOf builds <origin><path>#join=CODE, null without a code or page", () => {
  const location = { origin: "https://toys.example", pathname: "/play/" };
  assertEquals(inviteLinkOf(location, "K7QP"), "https://toys.example/play/#join=K7QP");
  assertEquals(inviteLinkOf(location, ""), null);
  assertEquals(inviteLinkOf(null, "K7QP"), null);
});

Deno.test("fragmentWithoutJoin keeps every other fragment part", () => {
  assertEquals(fragmentWithoutJoin("#join=K7QP"), "");
  assertEquals(fragmentWithoutJoin("#tab-guest&join=K7QP"), "#tab-guest");
  assertEquals(fragmentWithoutJoin("#join=K7QP&tab-guest&x=1"), "#tab-guest&x=1");
  assertEquals(fragmentWithoutJoin(""), "");
  assertEquals(fragmentWithoutJoin("#tab-guest"), "#tab-guest");
});

Deno.test("removeJoinFromPageFragment replaces the address without join=", () => {
  const calls: string[] = [];
  const scope = {
    location: { hash: "#tab-guest&join=K7QP", pathname: "/", search: "?level=hello" },
    history: {
      state: null,
      replaceState: (_: unknown, __: string, url?: string) => calls.push(url!),
    },
  };
  removeJoinFromPageFragment(scope);
  assertEquals(calls, ["/?level=hello#tab-guest"]);
  removeJoinFromPageFragment({ ...scope, location: { ...scope.location, hash: "#tab-guest" } });
  assertEquals(calls.length, 1, "nothing to remove: no history entry is replaced");
  removeJoinFromPageFragment({}); // headless: nothing happens
});

Deno.test("Game errors: String Tables first, then engine fallbacks by reason, then the code", () => {
  const notHost = {
    code: "TAE8932",
    key: "engine.errors.levelChangeRefused",
    params: { reason: "notHost", level: "level.x" },
  };
  assertEquals(engineFallbackText(notHost), "Only the host can change the Level.");
  assertEquals(
    engineFallbackText({ ...notHost, params: { reason: "invalidLevel", level: "level.x" } }),
    "There is no Level level.x.",
  );
  assertEquals(
    engineFallbackText({ ...notHost, params: {} }),
    "The Level cannot change now.",
  );
  const game = { code: "TOY1001", key: "game.errors.notInReach", params: { reach: "1.5" } };
  assertEquals(localizeGameError(null, game), "TOY1001");
  const strings = {
    has: (key: string) => key === "game.errors.notInReach",
    t: (_key: string, args?: Readonly<Record<string, string>>) => `Get closer (${args?.reach} m).`,
  };
  assertEquals(localizeGameError(strings, game), "Get closer (1.5 m).");
  assertEquals(fillPlaceholders("{a} and {b}", { a: "x" }), "x and {b}");
});

Deno.test("resolveRoomLevel: code Levels by key, Asset IDs as they are, else null", () => {
  const course = defineLevel({ name: "platformerCourse" });
  const levels = { platformerCourse: course };
  assertEquals(resolveRoomLevel("platformer-course", levels), course);
  assertEquals(resolveRoomLevel("level.net-yard", levels), "level.net-yard");
  assertEquals(resolveRoomLevel("missing-level", levels), null);
});

Deno.test("the raw payload codec copies one MessagePack value unchanged", () => {
  const writer = new MessagePackWriter(64);
  writer.writeArrayHeader(4);
  writer.writeString("crate-a");
  writer.writeInt(-3);
  writer.writeMapHeader(1);
  writer.writeString("k");
  writer.writeBool(true);
  writer.writeBytes(new Uint8Array([1, 2]));
  const bytes = writer.view().slice();
  const copy = new MessagePackWriter(64);
  copyMessagePackValue(new MessagePackReader(bytes, CLIENT_DECODE_LIMITS), copy);
  assertEquals(copy.view().slice(), bytes);
  assertEquals(fromBase64(toBase64(bytes)), bytes);
});
