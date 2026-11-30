/**
 * A small JSONC reader for Client Sync: JSON plus `//` and `/* *\/` comments and trailing commas,
 * the syntax Deno accepts in `deno.json`. Errors name the 1-based line and column.
 *
 * Shipped in the `ToyArtEngine.Client` package under `tools/` next to `client_sync.ts`, so it
 * imports nothing.
 *
 * @module
 */

/** A JSONC syntax error at a 1-based line and column. */
export class JsoncSyntaxError extends SyntaxError {
  readonly line: number;
  readonly column: number;

  constructor(problem: string, line: number, column: number) {
    super(`${problem} at line ${line}, column ${column}`);
    this.name = "JsoncSyntaxError";
    this.line = line;
    this.column = column;
  }
}

/** Parses JSONC text into plain JSON values; throws {@link JsoncSyntaxError}. */
export function parseJsonc(text: string): unknown {
  const reader = new JsoncReader(text);
  reader.skipTrivia();
  const value = reader.readValue();
  reader.skipTrivia();
  if (!reader.atEnd()) reader.fail("Unexpected text after the JSON value");
  return value;
}

class JsoncReader {
  #position = 0;

  readonly text: string;

  constructor(text: string) {
    this.text = text;
    // A byte order mark is not part of the document.
    if (text.charCodeAt(0) === 0xfeff) this.#position = 1;
  }

  atEnd(): boolean {
    return this.#position >= this.text.length;
  }

  fail(problem: string): never {
    const before = this.text.slice(0, this.#position);
    const line = before.split("\n").length;
    const column = this.#position - (before.lastIndexOf("\n") + 1) + 1;
    throw new JsoncSyntaxError(problem, line, column);
  }

  skipTrivia(): void {
    while (!this.atEnd()) {
      const char = this.text[this.#position];
      if (char === " " || char === "\t" || char === "\n" || char === "\r") {
        this.#position++;
      } else if (this.text.startsWith("//", this.#position)) {
        const end = this.text.indexOf("\n", this.#position);
        this.#position = end === -1 ? this.text.length : end;
      } else if (this.text.startsWith("/*", this.#position)) {
        const end = this.text.indexOf("*/", this.#position + 2);
        if (end === -1) this.fail("Unterminated block comment");
        this.#position = end + 2;
      } else {
        return;
      }
    }
  }

  readValue(): unknown {
    if (this.atEnd()) this.fail("Unexpected end of input");
    const char = this.text[this.#position];
    if (char === "{") return this.#readObject();
    if (char === "[") return this.#readArray();
    if (char === '"') return this.#readString();
    return this.#readLiteral();
  }

  #readObject(): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    this.#position++;
    this.skipTrivia();
    while (this.text[this.#position] !== "}") {
      if (this.text[this.#position] !== '"') this.fail("Expected a property name in double quotes");
      const key = this.#readString();
      this.skipTrivia();
      if (this.text[this.#position] !== ":") this.fail('Expected ":" after a property name');
      this.#position++;
      this.skipTrivia();
      result[key] = this.readValue();
      if (!this.#readSeparator("}")) break;
    }
    this.#position++;
    return result;
  }

  #readArray(): unknown[] {
    const result: unknown[] = [];
    this.#position++;
    this.skipTrivia();
    while (this.text[this.#position] !== "]") {
      result.push(this.readValue());
      if (!this.#readSeparator("]")) break;
    }
    this.#position++;
    return result;
  }

  /** After a member: consumes "," (true: more may follow) or stops at `close` (false). */
  #readSeparator(close: string): boolean {
    this.skipTrivia();
    const char = this.text[this.#position];
    if (char === ",") {
      this.#position++;
      this.skipTrivia();
      return true;
    }
    if (char === close) return false;
    this.fail(this.atEnd() ? "Unexpected end of input" : `Expected "," or "${close}"`);
  }

  #readString(): string {
    const start = this.#position;
    this.#position++;
    while (!this.atEnd()) {
      const char = this.text[this.#position];
      if (char === "\\") {
        this.#position += 2;
      } else if (char === '"') {
        this.#position++;
        return this.#parseToken(this.text.slice(start, this.#position), start) as string;
      } else if (char === "\n") {
        break;
      } else {
        this.#position++;
      }
    }
    this.#position = start;
    return this.fail("Unterminated string");
  }

  #readLiteral(): unknown {
    const start = this.#position;
    const match = /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      this.text.slice(start, start + 64),
    );
    if (match === null) this.fail(`Unexpected character "${this.text[start]}"`);
    this.#position += match[0].length;
    return this.#parseToken(match[0], start);
  }

  #parseToken(token: string, start: number): unknown {
    try {
      return JSON.parse(token);
    } catch {
      this.#position = start;
      return this.fail("Invalid token");
    }
  }
}
