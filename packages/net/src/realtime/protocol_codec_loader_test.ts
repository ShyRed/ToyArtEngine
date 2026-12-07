/**
 * M18 §2.3: the realtime transport loads the message codec on demand. Until it is there the
 * transport holds back `onOpen` and keeps received frames; a failed load closes the transport like
 * a failed socket, and the next attempt loads again.
 */

import { assert, assertEquals } from "@std/assert";
import * as generatedCodec from "../generated/protocol_codec.g.ts";
import { NetStatsRecorder } from "./net_stats.ts";
import { NetworkSimulator } from "./network_simulation.ts";
import {
  loadedProtocolCodec,
  loadProtocolCodec,
  type ProtocolCodec,
  resetProtocolCodecForTests,
} from "./protocol_codec_loader.ts";
import type { ToClientMessage } from "../generated/protocol.g.ts";
import type { WebSocketLike } from "./realtime_types.ts";
import { RealtimeTransport, type TransportHooks } from "./transport.ts";

/** A socket the test opens, feeds and closes by hand. */
class StubSocket implements WebSocketLike {
  binaryType: "arraybuffer" | "blob" = "blob";
  readyState = 0;
  readonly protocol = "toyart.v1.msgpack";
  readonly bufferedAmount = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: (string | Uint8Array)[] = [];
  closed = false;

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(data: unknown): void {
    this.onmessage?.({ data });
  }
  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
}

/** A codec load the test resolves or rejects. */
function deferredCodec(): {
  readonly importer: () => Promise<ProtocolCodec>;
  resolve(): void;
  reject(error: Error): void;
} {
  let resolve: (codec: ProtocolCodec) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<ProtocolCodec>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    importer: () => promise,
    resolve: () => resolve(generatedCodec),
    reject: (error) => reject(error),
  };
}

/** What the hooks saw, in order. */
function recordingHooks(log: string[]): TransportHooks {
  return {
    onOpen: () => log.push("open"),
    onReceive: () => log.push("receive"),
    onMessage: (message: ToClientMessage) => log.push(`message ${message.type}`),
    onInvalid: (error) => log.push(`invalid ${error.code}`),
    onClose: (code, reason) => log.push(`close ${code} ${reason}`),
  };
}

function transportOn(socket: StubSocket, log: string[]): RealtimeTransport {
  return new RealtimeTransport(socket, {
    encoding: "msgpack",
    now: () => 0,
    timers: { setTimeout: () => 0, clearTimeout: () => {} },
    simulator: new NetworkSimulator(),
    stats: new NetStatsRecorder(() => 0),
  }, recordingHooks(log));
}

/** Lets pending promise callbacks run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

const pong = generatedCodec.encodeMessage({
  type: "Pong",
  data: { clientTimeMs: 1, serverTimeMs: 2 },
}).slice();

Deno.test("the transport holds onOpen and received frames until the codec loads", async () => {
  const load = deferredCodec();
  resetProtocolCodecForTests(load.importer);
  try {
    const log: string[] = [];
    const socket = new StubSocket();
    transportOn(socket, log);
    socket.open();
    socket.receive(pong.buffer);
    await settle();
    assertEquals(log, [], "nothing reaches the client before the codec is there");
    assertEquals(loadedProtocolCodec(), null);

    load.resolve();
    await settle();
    assertEquals(log, ["open", "receive", "message Pong"]);
    assert(loadedProtocolCodec() !== null);
  } finally {
    resetProtocolCodecForTests();
  }
});

Deno.test("a failed codec load closes the transport; the next load tries again", async () => {
  const load = deferredCodec();
  let imports = 0;
  resetProtocolCodecForTests(() => {
    imports += 1;
    return imports === 1 ? load.importer() : Promise.resolve(generatedCodec);
  });
  try {
    const log: string[] = [];
    const socket = new StubSocket();
    transportOn(socket, log);
    socket.open();
    load.reject(new Error("offline"));
    await settle();
    assertEquals(log, ["close 1006 the message codec did not load: offline"]);
    assert(socket.closed);
    assertEquals(loadedProtocolCodec(), null);

    const codec = await loadProtocolCodec();
    assertEquals(imports, 2, "the failed load was forgotten");
    assertEquals(codec.encodeMessage, generatedCodec.encodeMessage);
    const opened: string[] = [];
    const next = new StubSocket();
    transportOn(next, opened);
    next.open();
    assertEquals(opened, ["open"], "a loaded codec opens at once");
  } finally {
    resetProtocolCodecForTests();
  }
});
