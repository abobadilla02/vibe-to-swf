/**
 * Map a JSON Pointer (as used by compiler diagnostics) to a span of the JSON
 * text, so the editor can select the exact value to repair.
 *
 * Why not JSON.parse? It reports no offsets, and its error text differs between
 * engines. This is a small strict parser that records where every value starts
 * and ends. It accepts exactly the JSON grammar (a differential test checks it
 * against JSON.parse).
 */

export interface Span {
  start: number;
  end: number;
}

interface Node extends Span {
  /** Object members (last duplicate wins, like JSON.parse) or array items. */
  children?: Map<string, Node> | Node[];
}

export type ParseResult =
  | { ok: true; root: Node }
  | { ok: false; offset: number; message: string };

const MAX_DEPTH = 200;
const WS = new Set([' ', '\t', '\n', '\r']);
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

class SyntaxProblem extends Error {
  constructor(
    readonly offset: number,
    message: string,
  ) {
    super(message);
  }
}

export function parseJson(text: string): ParseResult {
  let i = 0;

  const fail = (message: string, at = i): never => {
    throw new SyntaxProblem(at, message);
  };

  const skipWs = (): void => {
    while (i < text.length && WS.has(text[i]!)) i++;
  };

  const describe = (): string =>
    i >= text.length ? 'Unexpected end of input' : `Unexpected character ${JSON.stringify(text[i])}`;

  function parseString(): Span {
    const start = i;
    i++; // opening quote
    while (i < text.length) {
      const c = text[i]!;
      if (c === '"') {
        i++;
        return { start, end: i };
      }
      if (c === '\\') {
        const e = text[i + 1];
        if (e !== undefined && '"\\/bfnrt'.includes(e)) {
          i += 2;
        } else if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail('Invalid \\u escape', i);
          i += 6;
        } else {
          fail('Invalid escape sequence', i);
        }
      } else if (c < ' ') {
        fail('Control character in string (use \\n or \\t)', i);
      } else {
        i++;
      }
    }
    return fail('Unterminated string', start);
  }

  function parseValue(depth: number): Node {
    if (depth > MAX_DEPTH) fail('Nesting is too deep');
    skipWs();
    const start = i;
    const c = text[i];

    if (c === '{') {
      i++;
      const children = new Map<string, Node>();
      skipWs();
      if (text[i] === '}') {
        i++;
        return { start, end: i, children };
      }
      for (;;) {
        skipWs();
        if (text[i] !== '"') fail(i >= text.length ? 'Unexpected end of input' : 'Expected a property name in double quotes');
        const keySpan = parseString();
        const key = JSON.parse(text.slice(keySpan.start, keySpan.end)) as string;
        skipWs();
        if (text[i] !== ':') fail("Expected ':' after property name");
        i++;
        children.set(key, parseValue(depth + 1));
        skipWs();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return { start, end: i, children };
        }
        fail("Expected ',' or '}'");
      }
    }

    if (c === '[') {
      i++;
      const children: Node[] = [];
      skipWs();
      if (text[i] === ']') {
        i++;
        return { start, end: i, children };
      }
      for (;;) {
        children.push(parseValue(depth + 1));
        skipWs();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return { start, end: i, children };
        }
        fail("Expected ',' or ']'");
      }
    }

    if (c === '"') return parseString();

    for (const literal of ['true', 'false', 'null']) {
      if (text.startsWith(literal, i)) {
        i += literal.length;
        return { start, end: i };
      }
    }

    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (m !== null) {
      i += m[0].length;
      return { start, end: i };
    }
    return fail(describe());
  }

  try {
    const root = parseValue(0);
    skipWs();
    if (i < text.length) fail(`Unexpected character ${JSON.stringify(text[i])} after the JSON value`);
    return { ok: true, root };
  } catch (e) {
    if (e instanceof SyntaxProblem) return { ok: false, offset: e.offset, message: e.message };
    throw e;
  }
}

/** 1-based line and column of a text offset. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const end = Math.min(offset, text.length);
  for (let k = 0; k < end; k++) {
    if (text[k] === '\n') {
      line++;
      lineStart = k + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/** Diagnostics use "/" for the whole document; RFC 6901 uses "". Accept both. */
function tokens(pointer: string): string[] {
  if (pointer === '' || pointer === '/') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((t) => t.replace(/~1/g, '/').replace(/~0/g, '~'));
}

export interface Located extends Span {
  /** False when the pointer's target does not exist and the span is its nearest existing ancestor. */
  exact: boolean;
}

/**
 * Span of the value at `pointer`, or of its nearest existing ancestor (for example
 * a missing required property resolves to the object that lacks it).
 * Returns null when the text is not valid JSON.
 */
export function locate(text: string, pointer: string): Located | null {
  const parsed = parseJson(text);
  if (!parsed.ok) return null;

  let node = parsed.root;
  for (const token of tokens(pointer)) {
    const next: Node | undefined = Array.isArray(node.children)
      ? /^(0|[1-9]\d*)$/.test(token)
        ? node.children[Number(token)]
        : undefined
      : node.children?.get(token);
    if (next === undefined) return { start: node.start, end: node.end, exact: false };
    node = next;
  }
  return { start: node.start, end: node.end, exact: true };
}
