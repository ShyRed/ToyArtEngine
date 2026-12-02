/**
 * The F2 Network panel's Critical Data row (M12 §17): the newest applied revision and the size of
 * the last incoming `CriticalData` message; nothing before the first one.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { CriticalChunk } from "@toyart/core";
import type { NetTypeStats, RealtimeClient } from "@toyart/net";
import { criticalDataSummary } from "./network_panel.tsx";

function client(
  rows: readonly NetTypeStats[],
  chunks: readonly CriticalChunk[],
): Pick<RealtimeClient, "stats" | "critical"> {
  return {
    stats: { byType: () => rows } as unknown as RealtimeClient["stats"],
    critical: { chunks: () => chunks } as unknown as RealtimeClient["critical"],
  };
}

const row = (type: string, lastBytes: number): NetTypeStats => ({
  type: type as NetTypeStats["type"],
  direction: "in",
  messagesPerSecond: 0,
  bytesPerSecond: 0,
  totalBytes: lastBytes,
  lastBytes,
});

Deno.test("the Critical Data row shows the newest revision and the last message's bytes", () => {
  assertEquals(criticalDataSummary(client([row("Snapshot", 40)], [])), null);
  const chunks = [{ revision: 3 }, { revision: 5 }] as unknown as CriticalChunk[];
  assertEquals(
    criticalDataSummary(client([row("Snapshot", 40), row("CriticalData", 9210)], chunks)),
    { revision: 5, lastBytes: 9210 },
  );
});
