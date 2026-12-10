/**
 * The message subset (UI-08, M05 contract §10.2): an in-house ICU MessageFormat subset compiled
 * once at load (`{arg}`, `number`, `date`, `plural`, `selectordinal`, `select`, nesting, quoting;
 * parser in `message_parser.ts`). Every `Intl` object gets an explicit locale (I9) and is cached per
 * (locale, options) inside the compiled message, so no module-level state exists (I8).
 *
 * @module
 */

import { type ArgumentStyle, type MessagePart, parseMessage } from "./message_parser.ts";

/** Values of message arguments. */
export type MessageArgs = Readonly<Record<string, string | number | Date>>;

/** A compiled message: format(args, locale) with cached Intl objects. */
export interface CompiledMessage {
  readonly source: string;
  /** Argument names and kinds used ("string" | "number" | "date" | "plural" | "select"). */
  readonly args: Readonly<Record<string, string>>;
  format(args: MessageArgs | undefined, locale: string): string;
}

/** Compiles one message; TAE9501 with the offset on a syntax error. */
export function compileMessage(source: string): CompiledMessage {
  return new CompiledMessageImpl(source, parseMessage(source));
}

/**
 * Formats like `message.format`, calling `onMissing` once per argument the rendered branches need
 * but `args` lacks (TAE9505 reporting in the localization part). Internal.
 */
export function formatMessageReporting(
  message: CompiledMessage,
  args: MessageArgs | undefined,
  locale: string,
  onMissing: (name: string) => void,
): string {
  if (message instanceof CompiledMessageImpl) return message.formatWith(args, locale, onMissing);
  return message.format(args, locale);
}

/** The kind an argument style contributes to `CompiledMessage.args`. */
function kindOf(style: ArgumentStyle): string {
  if (style === "plain") return "string";
  if (style.startsWith("date")) return "date";
  return "number";
}

/** Collects argument kinds; a specific kind wins over "string", otherwise the first one stays. */
function collectArgs(parts: readonly MessagePart[], into: Record<string, string>): void {
  const note = (name: string, kind: string) => {
    if (!Object.hasOwn(into, name) || into[name] === "string") into[name] = kind;
  };
  for (const part of parts) {
    if (typeof part === "string" || part.kind === "pound") continue;
    if (part.kind === "argument") {
      note(part.name, kindOf(part.style));
      continue;
    }
    note(part.name, part.kind === "select" ? "select" : "plural");
    if (part.kind !== "select") { for (const body of part.exact.values()) collectArgs(body, into); }
    for (const body of Object.values(part.cases)) collectArgs(body, into);
  }
}

const NO_ARGS: MessageArgs = /* @__PURE__ */ Object.freeze({});
const DATE_STYLES = {
  dateShort: "short",
  dateMedium: "medium",
  dateLong: "long",
} as const;

/** The compiled message with its per-(locale, options) Intl cache. */
class CompiledMessageImpl implements CompiledMessage {
  readonly source: string;
  readonly args: Readonly<Record<string, string>>;
  readonly #parts: readonly MessagePart[];
  readonly #intl = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules>();

  constructor(source: string, parts: readonly MessagePart[]) {
    this.source = source;
    this.#parts = parts;
    const args: Record<string, string> = {};
    collectArgs(parts, args);
    this.args = Object.freeze(args);
  }

  format(args: MessageArgs | undefined, locale: string): string {
    return this.formatWith(args, locale, () => {});
  }

  formatWith(
    args: MessageArgs | undefined,
    locale: string,
    onMissing: (name: string) => void,
  ): string {
    return this.#render(this.#parts, args ?? NO_ARGS, locale, NaN, onMissing);
  }

  #render(
    parts: readonly MessagePart[],
    args: MessageArgs,
    locale: string,
    pound: number,
    onMissing: (name: string) => void,
  ): string {
    let out = "";
    for (const part of parts) {
      if (typeof part === "string") {
        out += part;
        continue;
      }
      if (part.kind === "pound") {
        out += Number.isNaN(pound) ? "#" : this.#number(locale, "number").format(pound);
        continue;
      }
      const value = args[part.name];
      if (value === undefined) {
        onMissing(part.name);
        out += `{${part.name}}`;
        continue;
      }
      if (part.kind === "argument") {
        out += this.#argument(value, part.style, locale);
      } else if (part.kind === "select") {
        const body = Object.hasOwn(part.cases, String(value))
          ? part.cases[String(value)]
          : part.cases.other;
        out += this.#render(body, args, locale, Number.NaN, onMissing); // no # in a select (ICU)
      } else {
        const number = toNumber(value);
        const type = part.kind === "plural" ? "cardinal" : "ordinal";
        const body = part.exact.get(number) ??
          part.cases[this.#plural(locale, type).select(number)] ?? part.cases.other;
        out += this.#render(body, args, locale, number, onMissing);
      }
    }
    return out;
  }

  #argument(value: string | number | Date, style: ArgumentStyle, locale: string): string {
    switch (style) {
      case "plain":
        if (typeof value === "number") return this.#number(locale, "number").format(value);
        if (value instanceof Date) return this.#date(locale, "short").format(value);
        return value;
      case "number":
      case "integer":
      case "percent":
        return this.#number(locale, style).format(toNumber(value));
      default:
        return this.#date(locale, DATE_STYLES[style]).format(toDate(value));
    }
  }

  #number(locale: string, style: "number" | "integer" | "percent"): Intl.NumberFormat {
    const key = `n|${style}|${locale}`;
    let format = this.#intl.get(key) as Intl.NumberFormat | undefined;
    if (format === undefined) {
      const options: Intl.NumberFormatOptions = style === "integer"
        ? { maximumFractionDigits: 0 }
        : style === "percent"
        ? { style: "percent" }
        : {};
      format = new Intl.NumberFormat(locale, options);
      this.#intl.set(key, format);
    }
    return format;
  }

  #date(locale: string, dateStyle: "short" | "medium" | "long"): Intl.DateTimeFormat {
    const key = `d|${dateStyle}|${locale}`;
    let format = this.#intl.get(key) as Intl.DateTimeFormat | undefined;
    if (format === undefined) {
      format = new Intl.DateTimeFormat(locale, { dateStyle });
      this.#intl.set(key, format);
    }
    return format;
  }

  #plural(locale: string, type: Intl.PluralRuleType): Intl.PluralRules {
    const key = `p|${type}|${locale}`;
    let rules = this.#intl.get(key) as Intl.PluralRules | undefined;
    if (rules === undefined) {
      rules = new Intl.PluralRules(locale, { type });
      this.#intl.set(key, rules);
    }
    return rules;
  }
}

function toNumber(value: string | number | Date): number {
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  return Number(value);
}

function toDate(value: string | number | Date): Date | number {
  if (typeof value === "number" || value instanceof Date) return value;
  return new Date(value);
}
