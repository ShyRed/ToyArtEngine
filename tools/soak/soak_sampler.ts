/**
 * Sampling of a soak run (M18 contract §16.3): every 10 s the Room's Tick and Tick profile
 * (`GET /api/admin/rooms/{id}`), the server process's memory (`GET /api/admin/status`) and each
 * bot's received bytes. The Admin API is read with an Admin API Key (`X-ToyArt-Admin-Key`); the
 * answers are checked field by field so a server without the M18 fields fails setup, not a check.
 *
 * @module
 */

/** Mean, p95 and max of a duration over a Room's last Ticks, ms (M18 §5.4). */
export interface TickStats {
  readonly meanMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

/** The part of `GET /api/admin/rooms/{id}` a soak reads. */
export interface AdminRoomDetail {
  readonly roomId: string;
  readonly kind: string;
  readonly players: number;
  readonly responding: boolean;
  readonly tick: TickStats | null;
  readonly tickProfile: Readonly<Record<string, TickStats>> | null;
}

/** The server process of `GET /api/admin/status` (M18 §5.4). */
export interface ProcessMemory {
  readonly workingSetBytes: number;
  readonly gcHeapBytes: number;
  readonly gcCollections: number;
}

/** One Room of `GET /api/admin/rooms`. */
export interface AdminRoomSummary {
  readonly roomId: string;
  readonly kind: string;
  readonly level: string;
  readonly players: number;
}

/** The Admin API calls of a soak. */
export interface SoakAdminApi {
  status(): Promise<ProcessMemory>;
  /** `POST /api/admin/gc`: a full collection, then the process memory (the live heap). */
  collect(): Promise<ProcessMemory>;
  rooms(): Promise<readonly AdminRoomSummary[]>;
  room(roomId: string): Promise<AdminRoomDetail>;
}

/** The Admin API Key header (M17 §7.1). */
export const ADMIN_KEY_HEADER = "X-ToyArt-Admin-Key";

/** Sampling interval, ms (§16.3). */
export const SAMPLE_INTERVAL_MS = 10_000;

/** An Admin API client for `origin` with `adminKey`; `fetchImpl` for tests. */
export function createSoakAdminApi(
  origin: string,
  adminKey: string,
  fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
): SoakAdminApi {
  const call = async (method: "GET" | "POST", path: string): Promise<unknown> => {
    const response = await fetchImpl(new URL(path, origin), {
      method,
      headers: { [ADMIN_KEY_HEADER]: adminKey, accept: "application/json" },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text}`);
    return JSON.parse(text);
  };
  const get = (path: string) => call("GET", path);
  return {
    status: async () => parseProcessMemory(await get("/api/admin/status")),
    collect: async () => parseProcessFields(await call("POST", "/api/admin/gc"), "gc"),
    rooms: async () => parseRoomList(await get("/api/admin/rooms")),
    room: async (roomId) =>
      parseRoomDetail(await get(`/api/admin/rooms/${encodeURIComponent(roomId)}`)),
  };
}

/** `status.process` of `GET /api/admin/status`; throws naming the missing field. */
export function parseProcessMemory(body: unknown): ProcessMemory {
  const process = field(objectOf(body, "status"), "process", "status");
  return parseProcessFields(process, "status.process");
}

/** The process memory fields of `body` (named `where` in errors). */
function parseProcessFields(body: unknown, where: string): ProcessMemory {
  const value = objectOf(body, where);
  return {
    workingSetBytes: numberField(value, "workingSetBytes", where),
    gcHeapBytes: numberField(value, "gcHeapBytes", where),
    gcCollections: numberField(value, "gcCollections", where),
  };
}

/** `GET /api/admin/rooms`; throws on a malformed answer. */
export function parseRoomList(body: unknown): AdminRoomSummary[] {
  const rooms = field(objectOf(body, "rooms answer"), "rooms", "rooms answer");
  if (!Array.isArray(rooms)) throw new Error("rooms answer: rooms is not an array");
  return rooms.map((room, index) => {
    const value = objectOf(room, `rooms[${index}]`);
    return {
      roomId: stringField(value, "roomId", `rooms[${index}]`),
      kind: stringField(value, "kind", `rooms[${index}]`),
      level: stringField(value, "level", `rooms[${index}]`),
      players: numberField(value, "players", `rooms[${index}]`),
    };
  });
}

/** `GET /api/admin/rooms/{id}`; `tick` and `tickProfile` are null while the Room does not answer. */
export function parseRoomDetail(body: unknown): AdminRoomDetail {
  const value = objectOf(body, "room detail");
  const players = field(value, "players", "room detail");
  if (!Array.isArray(players)) throw new Error("room detail: players is not an array");
  const tick = field(value, "tick", "room detail");
  const profile = field(value, "tickProfile", "room detail");
  const tickProfile: Record<string, TickStats> = {};
  if (profile !== null) {
    for (const [phase, stats] of Object.entries(objectOf(profile, "room detail.tickProfile"))) {
      tickProfile[phase] = parseTickStats(stats, `tickProfile.${phase}`);
    }
  }
  return {
    roomId: stringField(value, "roomId", "room detail"),
    kind: stringField(value, "kind", "room detail"),
    players: players.length,
    responding: field(value, "responding", "room detail") === true,
    tick: tick === null ? null : parseTickStats(tick, "tick"),
    tickProfile: profile === null ? null : tickProfile,
  };
}

function parseTickStats(value: unknown, where: string): TickStats {
  const stats = objectOf(value, where);
  return {
    meanMs: numberField(stats, "meanMs", where),
    p95Ms: numberField(stats, "p95Ms", where),
    maxMs: numberField(stats, "maxMs", where),
  };
}

function objectOf(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${where} is not an object`);
  }
  return value as Record<string, unknown>;
}

function field(value: Record<string, unknown>, name: string, where: string): unknown {
  if (!(name in value)) throw new Error(`${where} has no ${name} (a server before M18?)`);
  return value[name];
}

function numberField(value: Record<string, unknown>, name: string, where: string): number {
  const found = field(value, name, where);
  if (typeof found !== "number" || !Number.isFinite(found)) {
    throw new Error(`${where}.${name} is not a number`);
  }
  return found;
}

function stringField(value: Record<string, unknown>, name: string, where: string): string {
  const found = field(value, name, where);
  if (typeof found !== "string") throw new Error(`${where}.${name} is not a string`);
  return found;
}

/** One sample of a soak run. */
export interface SoakSample {
  /** Seconds since the soak started (bots joined). */
  readonly atS: number;
  /** The Room's Tick over its ring; null when the Room did not answer. */
  readonly tick: TickStats | null;
  readonly tickProfile: Readonly<Record<string, TickStats>> | null;
  readonly players: number;
  readonly process: ProcessMemory;
  /** Each bot's received bytes since it connected, by bot index. */
  readonly botBytes: readonly number[];
}

/** Options of {@link SoakSampler}. */
export interface SoakSamplerOptions {
  readonly api: SoakAdminApi;
  readonly roomId: string;
  /** Each bot's received bytes so far. */
  readonly botBytes: () => readonly number[];
  /** Seconds since the soak started. */
  readonly elapsedS: () => number;
}

/** Takes the samples of one soak run. */
export class SoakSampler {
  readonly #options: SoakSamplerOptions;
  readonly #samples: SoakSample[] = [];
  #timer: ReturnType<typeof setInterval> | null = null;
  #pending: Promise<void> = Promise.resolve();
  #errors: string[] = [];

  constructor(options: SoakSamplerOptions) {
    this.#options = options;
  }

  /** The samples so far, oldest first. */
  get samples(): readonly SoakSample[] {
    return this.#samples;
  }

  /** Sampling failures (an unanswered request); a soak reports them. */
  get errors(): readonly string[] {
    return this.#errors;
  }

  /** Takes one sample now and keeps it. */
  async sample(): Promise<SoakSample> {
    const botBytes = [...this.#options.botBytes()];
    const atS = this.#options.elapsedS();
    const [room, process] = await Promise.all([
      this.#options.api.room(this.#options.roomId),
      this.#options.api.status(),
    ]);
    const sample: SoakSample = {
      atS,
      tick: room.tick,
      tickProfile: room.tickProfile,
      players: room.players,
      process,
      botBytes,
    };
    this.#samples.push(sample);
    return sample;
  }

  /** Samples every `intervalMs` until {@link stop}; a failed sample is recorded in {@link errors}. */
  start(intervalMs = SAMPLE_INTERVAL_MS): void {
    if (this.#timer !== null) return;
    this.#timer = setInterval(() => {
      this.#pending = this.sample().then(
        () => {},
        (error) => {
          this.#errors.push(error instanceof Error ? error.message : String(error));
        },
      );
    }, intervalMs);
  }

  /** Stops sampling and waits for a sample in flight. */
  async stop(): Promise<void> {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
    await this.#pending;
  }
}
