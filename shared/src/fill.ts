// Fills a workflow step's words for one piece or brand. `{name}` takes a value from the context (`{fold.chars}` by
// path), `[if {name}: ...]` keeps its words only when the name has a value, `[if not {name}: ...]` only when it has
// none. One space after the colon is part of the clause's opening; anything after it, a line break or a second
// space, is part of its words. Clauses nest. Any other bracket is left as it is written.

export type FillContext = Record<string, unknown>;

const NAME = '[a-zA-Z][a-zA-Z0-9]*(?:[.-][a-zA-Z0-9]+)*';
const PLACEHOLDER = new RegExp(`\\{(${NAME})\\}`, 'g');
const CLAUSE = new RegExp(`^\\[if (not )?\\{(${NAME})\\}: ?`);

function valueOf(context: FillContext, name: string): unknown {
  if (name in context) return context[name];
  let at: unknown = context;
  for (const part of name.split('.')) {
    if (at === null || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/** Whether a value counts as given: words, a number other than 0, true, or a list with something in it. */
export function given(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== '';
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
}

function shown(value: unknown): string {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  if (Array.isArray(value)) return value.map(shown).filter(Boolean).join(', ');
  return String(value);
}

/** Where the bracket opened at `start` closes, counting the brackets inside it, or -1. */
function closing(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '[') depth++;
    else if (text[i] === ']' && --depth === 0) return i;
  }
  return -1;
}

export function fill(text: string, context: FillContext): string {
  let out = '';
  let plain = 0;
  for (let i = text.indexOf('[if '); i >= 0; i = text.indexOf('[if ', i)) {
    const head = CLAUSE.exec(text.slice(i));
    const end = head ? closing(text, i) : -1;
    if (!head || end < 0) {
      i += 4;
      continue;
    }
    out += fillNames(text.slice(plain, i), context);
    const wanted = given(valueOf(context, head[2]!)) !== Boolean(head[1]);
    if (wanted) out += fill(text.slice(i + head[0].length, end), context);
    plain = i = end + 1;
  }
  return out + fillNames(text.slice(plain), context);
}

const fillNames = (text: string, context: FillContext) => text.replace(PLACEHOLDER, (_, name: string) => shown(valueOf(context, name)));

/** Every name a text uses, in the order they first appear. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]!))];
}
