/**
 * The parser of the message subset (UI-08, M05 contract §10.2): turns one ICU-style message into a
 * tree of parts once, at load. Grammar: literal text; `{name}`; `{name, number}`,
 * `{name, number, integer}`, `{name, number, percent}`; `{name, date, short|medium|long}`;
 * `{name, plural, =N {…} one {…} other {…}}` with `#` (as in ICU, only in the plural's own case
 * bodies: a `#` inside a nested `select` is literal); `{name, selectordinal, …}`;
 * `{name, select, a {…} other {…}}`; nesting; `''` for an apostrophe and `'{…}'` for literal
 * braces. Everything else (including `offset:`) is TAE9501 with the offset.
 *
 * @module
 */

import { uiErrors } from "../ui_errors.ts";

/** How a simple argument is formatted. */
export type ArgumentStyle =
  | "plain"
  | "number"
  | "integer"
  | "percent"
  | "dateShort"
  | "dateMedium"
  | "dateLong";

/** One part of a parsed message. */
export type MessagePart =
  | string
  | { readonly kind: "argument"; readonly name: string; readonly style: ArgumentStyle }
  | { readonly kind: "pound" }
  | {
    readonly kind: "plural" | "selectordinal";
    readonly name: string;
    /** `=N` cases by their number. */
    readonly exact: ReadonlyMap<number, readonly MessagePart[]>;
    /** Category cases (`zero` … `other`). */
    readonly cases: Readonly<Record<string, readonly MessagePart[]>>;
  }
  | {
    readonly kind: "select";
    readonly name: string;
    readonly cases: Readonly<Record<string, readonly MessagePart[]>>;
  };

/** The plural categories a `plural` / `selectordinal` case may name. */
export const PLURAL_CATEGORIES: readonly string[] = ["zero", "one", "two", "few", "many", "other"];

const NAME_START = /[A-Za-z_]/;
const NAME_CHAR = /[A-Za-z0-9_]/;
const SELECT_KEY = /^[A-Za-z0-9_-]+$/;
const EXACT_KEY = /^=-?\d+(\.\d+)?$/;

/** Parses `source`; throws TAE9501 (with the offset and what was expected) on a syntax error. */
export function parseMessage(source: string): readonly MessagePart[] {
  return new MessageParser(source).parseRoot();
}

/** A recursive-descent parser over one message. */
class MessageParser {
  readonly source: string;
  #at = 0;

  constructor(source: string) {
    this.source = source;
  }

  parseRoot(): readonly MessagePart[] {
    const parts = this.#body(false, false);
    if (this.#at < this.source.length) this.#fail("text or '{' (unbalanced '}')");
    return parts;
  }

  /** Text and arguments up to an unconsumed `}` (nested) or the end. */
  #body(nested: boolean, inPlural: boolean): MessagePart[] {
    const parts: MessagePart[] = [];
    let text = "";
    const source = this.source;
    while (this.#at < source.length) {
      const char = source[this.#at];
      if (char === "'") {
        text += this.#apostrophe(inPlural);
        continue;
      }
      if (char === "}") break;
      if (char === "{") {
        if (text !== "") parts.push(text);
        text = "";
        this.#at += 1;
        parts.push(this.#argument());
        continue;
      }
      if (char === "#" && inPlural) {
        if (text !== "") parts.push(text);
        text = "";
        parts.push({ kind: "pound" });
        this.#at += 1;
        continue;
      }
      text += char;
      this.#at += 1;
    }
    if (nested && this.#at >= source.length) this.#fail("'}'");
    if (text !== "") parts.push(text);
    return parts;
  }

  /** `''` is an apostrophe; `'` before `{`, `}` (or `#` in a plural) quotes up to the next `'`. */
  #apostrophe(inPlural: boolean): string {
    const source = this.source;
    const next = source[this.#at + 1];
    if (next === "'") {
      this.#at += 2;
      return "'";
    }
    if (next !== "{" && next !== "}" && !(inPlural && next === "#")) {
      this.#at += 1;
      return "'";
    }
    let quoted = "";
    let i = this.#at + 1;
    for (;;) {
      if (i >= source.length) {
        this.#at = i;
        this.#fail("a closing apostrophe");
      }
      if (source[i] === "'") {
        if (source[i + 1] === "'") {
          quoted += "'";
          i += 2;
          continue;
        }
        this.#at = i + 1;
        return quoted;
      }
      quoted += source[i];
      i += 1;
    }
  }

  /** After `{`: `name`, then `}` or `, type …`. */
  #argument(): MessagePart {
    this.#space();
    const name = this.#name();
    this.#space();
    if (this.#peek() === "}") {
      this.#at += 1;
      return { kind: "argument", name, style: "plain" };
    }
    this.#expect(",", "',' or '}'");
    this.#space();
    const typeAt = this.#at;
    const type = this.#word();
    this.#space();
    switch (type) {
      case "number":
        return this.#numberArgument(name);
      case "date":
        return this.#dateArgument(name);
      case "plural":
      case "selectordinal":
        return this.#plural(name, type);
      case "select":
        return this.#select(name);
      default:
        this.#at = typeAt;
        return this.#fail("number, date, plural, selectordinal or select");
    }
  }

  #numberArgument(name: string): MessagePart {
    if (this.#peek() === "}") {
      this.#at += 1;
      return { kind: "argument", name, style: "number" };
    }
    this.#expect(",", "',' or '}'");
    this.#space();
    const styleAt = this.#at;
    const style = this.#word();
    if (style !== "integer" && style !== "percent") {
      this.#at = styleAt;
      this.#fail("integer or percent");
    }
    this.#space();
    this.#expect("}", "'}'");
    return { kind: "argument", name, style };
  }

  #dateArgument(name: string): MessagePart {
    this.#expect(",", "',' and a date style (short, medium or long)");
    this.#space();
    const styleAt = this.#at;
    const style = this.#word();
    const styles = { short: "dateShort", medium: "dateMedium", long: "dateLong" } as const;
    if (style !== "short" && style !== "medium" && style !== "long") {
      this.#at = styleAt;
      this.#fail("short, medium or long");
    }
    this.#space();
    this.#expect("}", "'}'");
    return { kind: "argument", name, style: styles[style] };
  }

  #plural(name: string, kind: "plural" | "selectordinal"): MessagePart {
    this.#expect(",", "','");
    const exact = new Map<number, readonly MessagePart[]>();
    const cases: Record<string, readonly MessagePart[]> = {};
    for (;;) {
      this.#space();
      if (this.#peek() === "}") break;
      const keyAt = this.#at;
      const key = this.#caseKey();
      if (key.startsWith("offset:")) {
        this.#at = keyAt;
        this.#fail("a plural case (offset: is not supported)");
      }
      const isExact = EXACT_KEY.test(key);
      if (!isExact && !PLURAL_CATEGORIES.includes(key)) {
        this.#at = keyAt;
        this.#fail("a plural category (zero, one, two, few, many, other) or =N");
      }
      if (isExact ? exact.has(Number(key.slice(1))) : Object.hasOwn(cases, key)) {
        this.#at = keyAt;
        this.#fail(`a new case (duplicate "${key}")`);
      }
      const body = this.#caseBody(true);
      if (isExact) exact.set(Number(key.slice(1)), body);
      else cases[key] = body;
    }
    return this.#closeChoice(name, cases, () => ({ kind, name, exact, cases }));
  }

  /** A select; `#` in its case bodies is literal, even inside a plural (ICU). */
  #select(name: string): MessagePart {
    this.#expect(",", "','");
    const cases: Record<string, readonly MessagePart[]> = {};
    for (;;) {
      this.#space();
      if (this.#peek() === "}") break;
      const keyAt = this.#at;
      const key = this.#caseKey();
      if (!SELECT_KEY.test(key)) {
        this.#at = keyAt;
        this.#fail("a select case (letters, digits, '_' or '-')");
      }
      if (Object.hasOwn(cases, key)) {
        this.#at = keyAt;
        this.#fail(`a new case (duplicate "${key}")`);
      }
      cases[key] = this.#caseBody(false);
    }
    return this.#closeChoice(name, cases, () => ({ kind: "select", name, cases }));
  }

  /** At the choice's `}`: checks for `other`, consumes the brace. */
  #closeChoice(
    name: string,
    cases: Readonly<Record<string, unknown>>,
    build: () => MessagePart,
  ): MessagePart {
    if (!Object.hasOwn(cases, "other")) this.#fail(`an "other" case for "${name}"`);
    this.#at += 1;
    return build();
  }

  #caseBody(inPlural: boolean): MessagePart[] {
    this.#space();
    this.#expect("{", "'{' (a case body)");
    const body = this.#body(true, inPlural);
    this.#expect("}", "'}'");
    return body;
  }

  #name(): string {
    const source = this.source;
    if (this.#at >= source.length || !NAME_START.test(source[this.#at])) {
      this.#fail("an argument name");
    }
    const start = this.#at;
    while (this.#at < source.length && NAME_CHAR.test(source[this.#at])) this.#at += 1;
    return source.slice(start, this.#at);
  }

  /** A run of letters (type and style words). */
  #word(): string {
    const start = this.#at;
    while (this.#at < this.source.length && /[a-z]/.test(this.source[this.#at])) this.#at += 1;
    return this.source.slice(start, this.#at);
  }

  /** A case selector: everything up to whitespace or `{` (`=1`, `one`, `offset:1`). */
  #caseKey(): string {
    const start = this.#at;
    while (this.#at < this.source.length && !/[\s{}]/.test(this.source[this.#at])) this.#at += 1;
    if (this.#at === start) this.#fail("a case selector");
    return this.source.slice(start, this.#at);
  }

  #space(): void {
    while (this.#at < this.source.length && /\s/.test(this.source[this.#at])) this.#at += 1;
  }

  #peek(): string | undefined {
    return this.source[this.#at];
  }

  #expect(char: string, expected: string): void {
    if (this.source[this.#at] !== char) this.#fail(expected);
    this.#at += 1;
  }

  #fail(expected: string): never {
    throw uiErrors.invalidMessage({ offset: this.#at, expected });
  }
}
