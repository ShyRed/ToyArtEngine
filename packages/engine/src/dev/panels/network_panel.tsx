/** @jsxImportSource preact */
/**
 * The Network panel (NET-20, M09 contract §11.5; its own engine tool panel since M22 §12.2,
 * Shift+F2, Studio-themed without inline style): number inputs for the
 * network simulator's latency, jitter and loss (`data-toyart-net-sim="latencyMs|jitterMs|
 * lossPercent"`), the JSON debug encoding toggle (`data-toyart-net-json`), a Drop connection button
 * (`data-toyart-net-drop`), a table of bytes/s and messages/s per message type and direction, and
 * (M12 §17) the Critical Data revision with the size of the last `CriticalData` message
 * (`data-toyart-net-critical`).
 * Marker attribute `data-toyart-dev-panel="network"` (a `check:bundle` forbidden string). It lives
 * with the other dev panels behind the gated dynamic import, so production bundles never contain
 * it. Without a realtime client it says so and shows no controls. Every label comes from an
 * `engine.net.panel.*` String Table key (I15).
 *
 * @module
 */

import type { NetworkSimulationSettings, RealtimeClient } from "@toyart/net";
import { useBound, useUi } from "@toyart/ui/preact";
import { useState } from "preact/hooks";
import type { BrowserGame } from "../../game.ts";

/** The simulator inputs: setting key, label key and the input's maximum. */
const SIMULATION_FIELDS: readonly {
  readonly key: keyof NetworkSimulationSettings;
  readonly labelKey: string;
  readonly max: number;
}[] = [
  { key: "latencyMs", labelKey: "engine.net.panel.latency", max: 60_000 },
  { key: "jitterMs", labelKey: "engine.net.panel.jitter", max: 60_000 },
  { key: "lossPercent", labelKey: "engine.net.panel.loss", max: 100 },
];

/** One row of the traffic table. */
interface TrafficRow {
  readonly type: string;
  readonly direction: "in" | "out";
  readonly bytesPerSecond: number;
  readonly messagesPerSecond: number;
}

/** The traffic rows of a client, rounded so the panel re-renders only on visible changes (JSON). */
function trafficText(client: RealtimeClient): string {
  const rows: TrafficRow[] = client.stats.byType()
    .filter((entry) => entry.totalBytes > 0)
    .map((entry) => ({
      type: entry.type,
      direction: entry.direction,
      bytesPerSecond: Math.round(entry.bytesPerSecond),
      messagesPerSecond: Math.round(entry.messagesPerSecond * 10) / 10,
    }));
  return JSON.stringify(rows);
}

/** The Critical Data row (M12 §17): the newest applied revision and the last message's bytes. */
export interface CriticalDataSummary {
  readonly revision: number;
  readonly lastBytes: number;
}

/** The Critical Data row of a client, or null before its first `CriticalData`. */
export function criticalDataSummary(
  client: Pick<RealtimeClient, "stats" | "critical">,
): CriticalDataSummary | null {
  const entry = client.stats.byType().find((row) =>
    row.type === "CriticalData" && row.direction === "in"
  );
  if (entry === undefined) return null;
  let revision = 0;
  for (const chunk of client.critical.chunks()) revision = Math.max(revision, chunk.revision);
  return { revision, lastBytes: entry.lastBytes };
}

/** Props of {@link SimulationInput}. */
interface SimulationInputProps {
  readonly client: RealtimeClient;
  readonly field: (typeof SIMULATION_FIELDS)[number];
  readonly label: string;
  readonly value: number;
}

/**
 * One simulator input. It applies every valid number as it is typed (`input`), and keeps what the
 * Player typed while it has focus: the panel re-renders on every traffic change, and a value
 * written back from the settings would otherwise overwrite a half-typed number before `change`.
 */
function SimulationInput({ client, field, label, value }: SimulationInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label class="tae-row">
      <span>{label}</span>
      <input
        class="tae-field"
        type="number"
        min="0"
        max={String(field.max)}
        step="1"
        value={draft ?? String(value)}
        data-toyart-net-sim={field.key}
        onInput={(event) => {
          const text = (event.currentTarget as HTMLInputElement).value;
          setDraft(text);
          const number = Number(text);
          if (text.trim() !== "" && Number.isFinite(number)) {
            client.simulation.set({ [field.key]: number });
          }
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

/** Props of {@link NetworkPanel}. */
export interface NetworkPanelProps {
  readonly game: BrowserGame;
}

/** The Network panel component. */
export function NetworkPanel({ game }: NetworkPanelProps) {
  const ui = useUi();
  const t = (key: string) => ui.localization.t(key);
  useBound(() => ui.localization.version); // labels follow the locale
  const status = useBound(() => game.room.status);
  const client = game.room.realtime;
  const encoding = useBound(() => client?.encoding ?? "msgpack");
  const settings = useBound(() => JSON.stringify(client?.simulation.settings ?? {}));
  const traffic = useBound(() => (client === null ? "[]" : trafficText(client)));
  const critical = useBound(() =>
    client === null ? "null" : JSON.stringify(criticalDataSummary(client))
  );
  const criticalRow = JSON.parse(critical) as CriticalDataSummary | null;
  const simulation = JSON.parse(settings) as Partial<NetworkSimulationSettings>;
  const rows = JSON.parse(traffic) as TrafficRow[];

  return (
    <section
      class="tae-section toy-dev-panel toy-dev-network"
      data-toyart-dev-panel="network"
      aria-label={t("engine.net.panel.title")}
    >
      <div class="tae-row">
        <span>{t("engine.net.panel.status")}</span>
        <output data-toyart-net-status="">{status}</output>
      </div>
      {client === null || status === "offline"
        ? <p class="toy-dev-network__offline">{t("engine.net.panel.offline")}</p>
        : (
          <>
            {SIMULATION_FIELDS.map((field) => (
              <SimulationInput
                key={field.key}
                client={client}
                field={field}
                label={t(field.labelKey)}
                value={simulation[field.key] ?? 0}
              />
            ))}
            <label class="tae-row">
              <span>{t("engine.net.panel.json")}</span>
              <input
                type="checkbox"
                checked={encoding === "json"}
                data-toyart-net-json=""
                onChange={(event) =>
                  void client.setEncoding(
                    (event.currentTarget as HTMLInputElement).checked ? "json" : "msgpack",
                  ).catch((error) => game.log.warn(`setEncoding failed: ${String(error)}`))}
              />
            </label>
            <button
              type="button"
              class="tae-button"
              data-toyart-net-drop=""
              onClick={() => client.dropConnection()}
            >
              {t("engine.net.panel.drop")}
            </button>
            {criticalRow === null ? null : (
              <div class="tae-row">
                <span>{t("engine.net.panel.criticalData")}</span>
                <output data-toyart-net-critical="">
                  {`r${criticalRow.revision}, ${
                    ui.localization.formatNumber(criticalRow.lastBytes)
                  } B`}
                </output>
              </div>
            )}
            <table class="toy-dev-network__table" data-toyart-net-traffic="">
              <thead>
                <tr>
                  <th>{t("engine.net.panel.message")}</th>
                  <th>{t("engine.net.panel.direction")}</th>
                  <th>{t("engine.net.panel.bytesPerSecond")}</th>
                  <th>{t("engine.net.panel.messagesPerSecond")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.type}:${row.direction}`}>
                    <td>{row.type}</td>
                    <td>{t(`engine.net.panel.${row.direction}`)}</td>
                    <td>{ui.localization.formatNumber(row.bytesPerSecond)}</td>
                    <td>{ui.localization.formatNumber(row.messagesPerSecond)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
    </section>
  );
}
