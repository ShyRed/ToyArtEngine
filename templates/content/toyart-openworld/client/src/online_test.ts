/**
 * Headless tests of the Room side of the gameplay with a fake Room and fake Game Actions (no
 * server): in a Room, touching a marble asks the server (`CollectMarble`) instead of collecting it
 * locally, `R` calls `DropMarble`, the HUD reads the inventory, a grab asks for ownership, and a
 * `Bump` reaches the box this client owns.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createGame,
  type Entity,
  type EntityId,
  type GameActions,
  type GameRoom,
  type HeadlessGame,
  teleport,
} from "@toyart/engine";
import { gameProject } from "../toyart.project.ts";
import { Bump, CollectMarble, DropMarble } from "./generated/game_protocol.g.ts";
import { heldMarbles } from "./marbles.ts";
import { connectOnline } from "./online.ts";

/** One recorded Game Action call. */
interface Call {
  readonly action: string;
  readonly request: unknown;
}

/** A Game linked to a fake joined Room whose actions answer from `answers` (by action name). */
async function startInRoom(answers: Record<string, unknown> = {}) {
  const game = createGame({ headless: true, project: gameProject });
  await game.start();
  const calls: Call[] = [];
  const ownershipRequests: EntityId[] = [];
  const bumpHandlers: ((world: unknown, entity: EntityId, payload: unknown) => void)[] = [];
  const room = {
    info: { roomId: "room-1" },
    inventory: { count: (itemId: string) => (itemId === "marble" ? 3 : 0) },
    requestOwnership: (entity: EntityId) => {
      ownershipRequests.push(entity);
      return Promise.resolve(true);
    },
    releaseOwnership: () => Promise.resolve(),
    onEntityMessage: (_message: unknown, handler: (typeof bumpHandlers)[number]) => {
      bumpHandlers.push(handler);
      return () => {};
    },
  } as unknown as GameRoom;
  const actions = {
    call: (action: { name: string }, request: unknown) => {
      calls.push({ action: action.name, request });
      return Promise.resolve(answers[action.name] ?? {});
    },
    localize: () => "",
  } as unknown as GameActions;
  connectOnline({ world: game.world, room, actions, log: game.log });
  return { game, calls, ownershipRequests, bumpHandlers };
}

function entityByUid(game: HeadlessGame, uid: string): Entity {
  const id = game.world.resource("stableIds").get(uid);
  const entity = id === undefined ? undefined : game.world.get(id);
  assert(entity !== undefined, `the Level has an Entity with the Stable ID ${uid}`);
  return entity;
}

Deno.test("in a Room a touched marble is collected through CollectMarble, not locally", async () => {
  const { game, calls } = await startInRoom();
  const player = entityByUid(game, "player");
  teleport(game.world, player.id, { x: 1.5, y: 0.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 30 });
  game.step(30);

  assertEquals(calls.filter((call) => call.action === CollectMarble.name), [
    { action: "CollectMarble", request: { stableId: "marble-1" } },
  ]);
  // The server removes it (an Edit Layer op); until then the marble stays.
  assertEquals(game.world.query({ with: ["marble"] }).entities.length, 5);
  assertEquals(game.world.resource("marbles").collected, 0);
  game.stop();
});

Deno.test("in a Room R calls DropMarble and the new marble is not collected at once", async () => {
  const { game, calls } = await startInRoom({ DropMarble: { stableId: "e-dropped" } });
  game.input.press("dropMarble", { ticks: 1 });
  game.step(2);
  await Promise.resolve();

  assertEquals(calls.map((call) => call.action), [DropMarble.name]);
  assertEquals(game.world.resource("marbles").dropped, ["e-dropped"]);
  game.stop();
});

Deno.test("in a Room the HUD count is the inventory's marble count", async () => {
  const { game } = await startInRoom();
  assertEquals(heldMarbles(game.world), 3);
  game.stop();
});

Deno.test("in a Room E asks the server for the box and carries it once granted", async () => {
  const { game, ownershipRequests } = await startInRoom();
  const player = entityByUid(game, "player");
  const box = entityByUid(game, "toy-box-2");
  teleport(game.world, player.id, { x: 1.5, y: 0.5, z: 1.5 });
  game.step(5);

  game.input.press("interact", { ticks: 1 });
  game.step(1);
  assertEquals(ownershipRequests, [box.id]);
  assertEquals(game.world.resource("carry").held, null);
  await Promise.resolve();
  game.step(1);

  assertEquals(game.world.resource("carry").held, box.id);
  game.stop();
});

Deno.test("a Bump sent to a box this client owns pushes it", async () => {
  const { game, bumpHandlers } = await startInRoom();
  const box = entityByUid(game, "toy-box-1");
  assertEquals(bumpHandlers.length, 1);

  bumpHandlers[0](game.world, box.id, { x: 2, z: -1 });

  assertEquals(box.rigidBody!.velocity.x, 2);
  assertEquals(box.rigidBody!.velocity.z, -1);
  assertEquals(Bump.tag, 10100);
  game.stop();
});
