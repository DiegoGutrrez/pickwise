/**
 * Parser for OP.GG's compact text format (`Class(values…)`), which most of its MCP tools answer with.
 *
 * An answer is a header that declares each class's fields, a blank line, and one expression:
 *
 * ```
 * class LolGetChampionSynergies: data
 * class Data: synergies
 * class Synergie: champion_name,synergy_champion_name,synergy_position,score_rank,score,play,win,win_rate
 *
 * LolGetChampionSynergies(Data([Synergie("Nautilus","Kai'Sa","ADC",1,0,16708,8094,0.48),…]))
 * ```
 *
 * Values are JSON strings, numbers, `true`, `false`, `null`, `[lists]` and nested `Class(…)`. A class
 * instance becomes an object whose keys are the field names its declaration lists, in order. The header
 * is authoritative: an instance with more or fewer values than declared fields is a format error.
 */

export type CompactValue = string | number | boolean | null | CompactValue[] | CompactObject;
export interface CompactObject {
  [field: string]: CompactValue;
}

/** The text does not follow the format. The adapter turns it into a `SourceFormatError`. */
export class CompactParseError extends Error {
  constructor(
    message: string,
    /** The class declarations found, for the structural fingerprint when the body cannot be parsed. */
    readonly declarations: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = 'CompactParseError';
  }
}

export interface CompactDocument {
  /** Class name to its field names, from the header. */
  classes: Record<string, string[]>;
  root: CompactValue;
}

const MAX_DEPTH = 64;

export function parseCompact(text: string): CompactDocument {
  const normalized = text.replace(/\r\n/g, '\n');
  const split = normalized.search(/\n\s*\n/);
  if (split < 0) throw new CompactParseError('No blank line between the class declarations and the data');
  const classes = parseDeclarations(normalized.slice(0, split));
  const body = normalized.slice(split).trim();
  if (body === '') throw new CompactParseError('Empty body', classes);
  try {
    const reader = new Reader(body, classes);
    const root = reader.value(0);
    reader.end();
    return { classes, root };
  } catch (error) {
    if (error instanceof CompactParseError) throw new CompactParseError(error.message, classes);
    throw error;
  }
}

function parseDeclarations(header: string): Record<string, string[]> {
  const classes: Record<string, string[]> = {};
  for (const line of header.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const match = /^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(trimmed);
    if (!match) throw new CompactParseError(`Unexpected header line: ${trimmed.slice(0, 80)}`, classes);
    const [, name = '', fields = ''] = match;
    classes[name] = fields
      .split(',')
      .map((field) => field.trim())
      .filter((field) => field !== '');
  }
  return classes;
}

class Reader {
  private position = 0;

  constructor(
    private readonly text: string,
    private readonly classes: Record<string, string[]>,
  ) {}

  end(): void {
    this.skipSpace();
    if (this.position < this.text.length) this.fail('Unexpected text after the expression');
  }

  value(depth: number): CompactValue {
    if (depth > MAX_DEPTH) this.fail('Nested too deep');
    this.skipSpace();
    const char = this.text[this.position];
    if (char === undefined) return this.fail('Unexpected end of text');
    if (char === '"') return this.string();
    if (char === '[') return this.list(depth);
    if (char === '-' || (char >= '0' && char <= '9')) return this.number();
    if (/[A-Za-z_]/.test(char)) return this.word(depth);
    return this.fail(`Unexpected character "${char}"`);
  }

  private string(): string {
    const start = this.position;
    this.position++;
    for (;;) {
      const char = this.text[this.position];
      if (char === undefined) this.fail('Unterminated string');
      this.position++;
      if (char === '\\') this.position++;
      else if (char === '"') break;
    }
    try {
      return JSON.parse(this.text.slice(start, this.position)) as string;
    } catch {
      return this.fail('Invalid string');
    }
  }

  private number(): number {
    const match = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.text.slice(this.position));
    if (!match) return this.fail('Invalid number');
    this.position += match[0].length;
    return Number(match[0]);
  }

  private list(depth: number): CompactValue[] {
    this.position++;
    const items: CompactValue[] = [];
    this.skipSpace();
    if (this.text[this.position] === ']') {
      this.position++;
      return items;
    }
    for (;;) {
      items.push(this.value(depth + 1));
      this.skipSpace();
      const char = this.text[this.position++];
      if (char === ']') return items;
      if (char !== ',') this.fail('Expected "," or "]" in a list');
    }
  }

  private word(depth: number): CompactValue {
    const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.text.slice(this.position));
    const name = match?.[0] ?? '';
    this.position += name.length;
    if (this.text[this.position] !== '(') {
      if (name === 'true') return true;
      if (name === 'false') return false;
      if (name === 'null') return null;
      return this.fail(`Unexpected word "${name}"`);
    }
    this.position++;
    const fields = this.classes[name];
    if (!fields) return this.fail(`Class ${name} is not declared in the header`);

    const args: CompactValue[] = [];
    this.skipSpace();
    if (this.text[this.position] === ')') {
      this.position++;
    } else {
      for (;;) {
        args.push(this.value(depth + 1));
        this.skipSpace();
        const char = this.text[this.position++];
        if (char === ')') break;
        if (char !== ',') this.fail(`Expected "," or ")" in ${name}`);
      }
    }
    if (args.length !== fields.length) {
      return this.fail(`${name} declares ${fields.length} fields but has ${args.length} values`);
    }
    const object: CompactObject = {};
    fields.forEach((field, index) => {
      object[field] = args[index] as CompactValue;
    });
    return object;
  }

  private skipSpace(): void {
    while (this.position < this.text.length && /\s/.test(this.text[this.position] as string)) this.position++;
  }

  private fail(message: string): never {
    throw new CompactParseError(`${message} (at character ${this.position})`);
  }
}
