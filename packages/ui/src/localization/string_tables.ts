/**
 * The String Tables of one runtime and the per-key fallback chain (M05 contract §10.3): Game tables
 * of the resolved locale, of its language and of the default locale, then the engine tables in the
 * same order (the eager engine tables, then the tables opt-in engine entries add with
 * {@link StringTables.addEngine}), then the engine `en` table. The search order is computed once per locale or table
 * change, so a lookup is a walk over a short array. Messages compile on first use and stay cached
 * per table.
 *
 * With the Pseudo-locale enabled (dev and automation builds, M22 §19.2) `qps` is one of the
 * locales; while it is resolved, lookups walk the `en` chain and return the Pseudo-locale form of
 * the message (`pseudoLocalize`, compiled once per table and key).
 *
 * On-demand parts (M22 §2.3): the locales of the lazy engine tables (German) are listed from the
 * start, and a table loads the first time a lookup chain names its locale; the Pseudo-locale's
 * generator loads when `qps` is listed. Until they arrive lookups fall back along the chain (to
 * English); {@link StringTablesHooks.loaded} then lets the owner re-resolve and re-localize.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import {
  ENGINE_FALLBACK_LOCALE,
  ENGINE_LAZY_STRING_TABLES,
  ENGINE_STRING_TABLES,
  type LazyStringTable,
} from "./engine_strings.ts";
import { type CompiledMessage, compileMessage } from "./message_format.ts";
import { languageOf } from "./resolve_locale.ts";
import type { StringTableDocument } from "./string_table_format.ts";

/** The Pseudo-locale's code (M22 §19.2; `pseudo_locale.ts` loads on demand). */
const PSEUDO_LOCALE = "qps";
/** The locale a Pseudo-locale text is generated from. */
const PSEUDO_SOURCE_LOCALE = "en";

/** What the owner of the tables (the localization part) provides for on-demand loads. */
export interface StringTablesHooks {
  /** Counts an on-demand load (the Work Queue `ui-modules`); returns it unchanged. */
  track<T>(loading: Promise<T>): Promise<T>;
  /** Called after an on-demand table or the Pseudo-locale generator arrived (or failed). */
  loaded(): void;
}

/** No counting, nothing to re-resolve (tests that build tables directly). */
const NO_HOOKS: StringTablesHooks = { track: (loading) => loading, loaded: () => {} };

/** One lazy engine table and its state (a failed load is not retried; English stays). */
interface LazySlot {
  readonly source: LazyStringTable;
  table: StringTableDocument | null;
  state: "idle" | "loading" | "loaded" | "failed";
}
/** A found message and the locale of the table that supplied it (formatting uses that locale). */
export interface FoundMessage {
  readonly message: CompiledMessage;
  readonly locale: string;
}

/** Engine and Game tables plus the lookup chain of the resolved locale. */
export class StringTables {
  readonly #defaultLocale: string;
  /** Game tables by Asset ID (or document id for addTable), in insertion order. */
  readonly #game = new Map<string, StringTableDocument>();
  /** Engine tables of opt-in entries (kit, default Screens) by id, after the eager engine tables. */
  readonly #engineExtra = new Map<string, StringTableDocument>();
  readonly #compiled = new WeakMap<StringTableDocument, Map<string, CompiledMessage>>();
  /** Pseudo-locale messages per source table. */
  readonly #pseudoCompiled = new WeakMap<StringTableDocument, Map<string, CompiledMessage>>();
  /** The Pseudo-locale is listed (dev and automation builds). */
  #pseudoEnabled = false;
  /** The resolved locale is the Pseudo-locale: lookups return generated messages. */
  #pseudoActive = false;
  #order: readonly StringTableDocument[] = [];
  #locales: readonly string[] = [];
  #chainLocale = "";
  readonly #lazy: readonly LazySlot[];
  readonly #hooks: StringTablesHooks;
  /** Lazy engine tables loading now. */
  #lazyPending = 0;
  /** The Pseudo-locale generator once loaded. */
  #pseudoLocalize: ((text: string) => string) | null = null;

  constructor(
    defaultLocale: string,
    hooks: StringTablesHooks = NO_HOOKS,
    lazyTables: readonly LazyStringTable[] = ENGINE_LAZY_STRING_TABLES,
  ) {
    this.#defaultLocale = defaultLocale;
    this.#hooks = hooks;
    this.#lazy = lazyTables.map((source) => ({ source, table: null, state: "idle" }));
    this.#updateLocales();
  }

  /** Lazy engine tables loading now (missing-key warnings wait for them). */
  get lazyPending(): number {
    return this.#lazyPending;
  }

  /** Locales with at least one table (engine tables count), sorted. */
  get locales(): readonly string[] {
    return this.#locales;
  }

  /** Every Game table (tests and tools). */
  get gameTables(): readonly StringTableDocument[] {
    return [...this.#game.values()];
  }

  /** Adds or replaces a Game table (hot reload replaces by id). */
  addGame(id: string, table: StringTableDocument): void {
    this.#game.set(id, table);
    this.#updateLocales();
    this.setChain(this.#chainLocale);
  }

  /**
   * Adds or replaces (by id) an engine table of an opt-in engine entry: it ranks with the engine
   * tables, so every Game table still overrides its keys.
   */
  addEngine(table: StringTableDocument): void {
    this.#engineExtra.set(table.id, table);
    this.#updateLocales();
    this.setChain(this.#chainLocale);
  }

  /** Lists the Pseudo-locale `qps` among the locales (dev and automation builds, M22 §19.2). */
  enablePseudoLocale(): void {
    if (this.#pseudoEnabled) return;
    this.#pseudoEnabled = true;
    this.#updateLocales();
    this.setChain(this.#chainLocale);
    this.#loadOnDemand(
      import("./pseudo_locale.ts").then((module) => {
        this.#pseudoLocalize = module.pseudoLocalize;
      }),
    );
  }

  /** Removes a Game table; false when it was not there. */
  removeGame(id: string): boolean {
    if (!this.#game.delete(id)) return false;
    this.#updateLocales();
    this.setChain(this.#chainLocale);
    return true;
  }

  /** Recomputes the search order for the resolved locale. */
  setChain(locale: string): void {
    this.#chainLocale = locale;
    this.#pseudoActive = this.#pseudoEnabled && locale === PSEUDO_LOCALE;
    const source = this.#pseudoActive ? PSEUDO_SOURCE_LOCALE : locale;
    const chain: string[] = [];
    for (const candidate of [source, languageOf(source), this.#defaultLocale]) {
      if (candidate !== "" && !chain.includes(candidate)) chain.push(candidate);
    }
    const game = [...this.#game.values()].reverse();
    const order: StringTableDocument[] = [];
    for (const candidate of chain) {
      for (const table of game) if (table.locale === candidate) order.push(table);
    }
    const lazy: StringTableDocument[] = [];
    for (const slot of this.#lazy) {
      if (slot.table !== null) lazy.push(slot.table);
      else if (slot.state === "idle" && chain.includes(slot.source.locale)) this.#loadTable(slot);
    }
    const engine = [...ENGINE_STRING_TABLES, ...lazy, ...this.#engineExtra.values()];
    for (const candidate of [...chain, ENGINE_FALLBACK_LOCALE]) {
      for (const table of engine) {
        if (table.locale === candidate && !order.includes(table)) order.push(table);
      }
    }
    this.#order = order;
  }

  /** The message for `key` along the chain, or null when no table has it. */
  lookup(key: string): FoundMessage | null {
    const order = this.#order;
    for (let i = 0; i < order.length; i++) {
      const table = order[i];
      if (!Object.hasOwn(table.strings, key)) continue;
      const pseudo = this.#pseudoActive && this.#pseudoLocalize !== null;
      const cache = pseudo ? this.#pseudoCompiled : this.#compiled;
      let compiled = cache.get(table);
      if (compiled === undefined) cache.set(table, compiled = new Map());
      let message = compiled.get(key);
      if (message === undefined) {
        const text = table.strings[key];
        message = compileMessage(pseudo ? this.#pseudoLocalize!(text) : text);
        compiled.set(key, message);
      }
      return { message, locale: table.locale };
    }
    return null;
  }

  /** Starts loading a lazy engine table; a failure is logged once and keeps the fallback. */
  #loadTable(slot: LazySlot): void {
    slot.state = "loading";
    this.#lazyPending += 1;
    this.#loadOnDemand(
      slot.source.load().then((table) => {
        slot.table = table;
        slot.state = "loaded";
      }, (error) => {
        slot.state = "failed";
        getLogger("ui").warn(
          `The ${slot.source.locale} engine String Table could not load: ${String(error)}`,
        );
      }).finally(() => (this.#lazyPending -= 1)),
    );
  }

  /** Counts `loading`; once it settles, re-chains and tells the owner (inside the count). */
  #loadOnDemand(loading: Promise<void>): void {
    this.#hooks.track(
      loading.catch(() => {}).then(() => {
        this.setChain(this.#chainLocale);
        this.#hooks.loaded();
      }),
    );
  }

  #updateLocales(): void {
    const locales = new Set<string>();
    for (const table of ENGINE_STRING_TABLES) locales.add(table.locale);
    for (const slot of this.#lazy) locales.add(slot.source.locale);
    for (const table of this.#engineExtra.values()) locales.add(table.locale);
    for (const table of this.#game.values()) locales.add(table.locale);
    if (this.#pseudoEnabled) locales.add(PSEUDO_LOCALE);
    this.#locales = Object.freeze([...locales].sort());
  }
}
