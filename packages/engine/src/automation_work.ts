/**
 * Automation additions of M24 (contract §3.3; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.settle()` and `__toyart.pendingWork()` forward to the Game's Work Queue Registry
 * (`game.work`, ADR 0131). Everything that crosses it is JSON.
 *
 * @module
 */

import type { PendingWork, SettleOptions, SettleReport } from "@toyart/core";
import type { AutomationHost } from "./automation.ts";

/** The M24 automation methods (merged into ToyArtAutomation). */
export interface WorkAutomationMember {
  /** `game.work.settle(options)` (QA-24). */
  settle(options?: SettleOptions): Promise<SettleReport>;
  /** `game.work.pendingWork()`. */
  pendingWork(): PendingWork;
}

/** The members forwarding to `host.game.work`. */
export function createWorkAutomation(host: AutomationHost): WorkAutomationMember {
  const work = () => host.game.work;
  return {
    settle: (options) => work().settle(options),
    pendingWork: () => work().pendingWork(),
  };
}
