export type AngleMode = 'DEG' | 'RAD';

export interface EvalOptions {
  angleMode: AngleMode;
  ans: number;
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'postfix'; value: '%' | '!' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'cbrt',
  'log',
  'ln',
  'exp',
  'abs',
  'round',
  'floor',
  'ceil',
  'pow',
  'min',
  'max',
]);

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0) {
    throw new Error('Factorial requires a non-negative integer.');
  }
  const rounded = Math.round(n);
  if (Math.abs(n - rounded) > 1e-9) {
    throw new Error('Factorial requires an integer.');
  }
  if (rounded > 170) {
    throw new Error('Factorial overflow (max 170!).');
  }
  let res = 1;
  for (let i = 2; i <= rounded; i++) {
    res *= i;
  }
  return res;
}

function tokenize(raw: string): Token[] {
  const expr = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/,/g, '')
    .trim();

  if (!expr) {
    throw new Error('Empty expression');
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Number literal (including scientific notation like 1.5e6)
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotSeen = false;
      while (i < expr.length && (/[0-9]/.test(expr[i]) || (expr[i] === '.' && !dotSeen))) {
        if (expr[i] === '.') dotSeen = true;
        numStr += expr[i];
        i += 1;
      }
      if (numStr === '.') {
        throw new Error('Invalid decimal point');
      }
      // Optional scientific notation exponent (e.g., 1e-5 or 2E4)
      if (
        i < expr.length &&
        (expr[i] === 'e' || expr[i] === 'E') &&
        (i + 1 < expr.length &&
          (/[0-9]/.test(expr[i + 1]) ||
            ((expr[i + 1] === '+' || expr[i + 1] === '-') &&
              i + 2 < expr.length &&
              /[0-9]/.test(expr[i + 2]))))
      ) {
        numStr += expr[i];
        i += 1;
        if (expr[i] === '+' || expr[i] === '-') {
          numStr += expr[i];
          i += 1;
        }
        while (i < expr.length && /[0-9]/.test(expr[i])) {
          numStr += expr[i];
          i += 1;
        }
      }

      const val = Number(numStr);
      if (!Number.isFinite(val)) {
        throw new Error('Number out of range');
      }
      tokens.push({ type: 'number', value: val });
      continue;
    }

    // Identifiers: functions or constants (pi, e, ans, mod)
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i];
        i += 1;
      }
      const lower = ident.toLowerCase();
      tokens.push({ type: 'ident', value: lower });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '%' || ch === '!') {
      tokens.push({ type: 'postfix', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === ';') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}"`);
  }

  // Insert implicit multiplication where appropriate:
  // number|rparen|postfix|constIdent followed by lparen|ident
  // number|rparen|postfix followed by number (rare, e.g. )2 )
  const result: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx];
    const prev = result[result.length - 1];
    if (prev) {
      const prevIsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        prev.type === 'postfix' ||
        (prev.type === 'ident' && !FUNCTIONS.has(prev.value));

      const currStartsValue =
        curr.type === 'lparen' ||
        curr.type === 'ident' ||
        curr.type === 'number';

      if (prevIsValue && currStartsValue) {
        // Don't insert * between function name and (
        if (!(prev.type === 'ident' && FUNCTIONS.has(prev.value) && curr.type === 'lparen')) {
          result.push({ type: 'op', value: '*' });
        }
      }
    }
    result.push(curr);
  }

  return result;
}

class Parser {
  private tokens: Token[];
  private pos = 0;
  private options: EvalOptions;

  constructor(tokens: Token[], options: EvalOptions) {
    this.tokens = tokens;
    this.options = options;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const t = this.tokens[this.pos];
    this.pos += 1;
    return t;
  }

  parse(): number {
    const val = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Invalid expression syntax');
    }
    if (!Number.isFinite(val)) {
      throw new Error('Result is undefined or infinite');
    }
    // Clean floating-point noise like 0.1 + 0.2 = 0.30000000000000004
    return Math.abs(val) < 1e-14 ? 0 : Number(val.toPrecision(14));
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();

    while (true) {
      const t = this.peek();
      if (!t || t.type !== 'op' || (t.value !== '+' && t.value !== '-')) {
        break;
      }
      const op = t.value;
      this.consume();

      // Check for business percentage markup/discount: e.g. 1000 + 18% or 500 - 20%
      const rightResult = this.parseMulDivWithPctFlag();
      if (rightResult.isDirectPct) {
        const delta = left * rightResult.value;
        left = op === '+' ? left + delta : left - delta;
      } else {
        left = op === '+' ? left + rightResult.value : left - rightResult.value;
      }
    }

    return left;
  }

  private parseMulDivWithPctFlag(): { value: number; isDirectPct: boolean } {
    const startPos = this.pos;
    let left = this.parseUnary();
    let isDirectPct =
      this.pos > startPos &&
      this.tokens[this.pos - 1]?.type === 'postfix' &&
      (this.tokens[this.pos - 1] as { type: 'postfix'; value: '%' | '!' }).value === '%';

    while (true) {
      const t = this.peek();
      if (!t || t.type !== 'op' || (t.value !== '*' && t.value !== '/')) {
        break;
      }
      isDirectPct = false;
      const op = t.value;
      this.consume();
      const right = this.parseUnary();
      if (op === '*') {
        left *= right;
      } else {
        if (Math.abs(right) < 1e-15) {
          throw new Error('Cannot divide by zero');
        }
        left /= right;
      }
    }

    return { value: left, isDirectPct };
  }

  private parseMulDiv(): number {
    return this.parseMulDivWithPctFlag().value;
  }

  private parseUnary(): number {
    const t = this.peek();
    if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
      this.consume();
      const val = this.parseUnary();
      return t.value === '-' ? -val : val;
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePostfix();
    const t = this.peek();
    if (t && t.type === 'op' && t.value === '^') {
      this.consume();
      const exp = this.parseUnary();
      const res = Math.pow(base, exp);
      if (!Number.isFinite(res)) {
        throw new Error('Math domain error');
      }
      return res;
    }
    return base;
  }

  private parsePostfix(): number {
    let val = this.parsePrimary();
    while (true) {
      const t = this.peek();
      if (!t || t.type !== 'postfix') break;
      this.consume();
      if (t.value === '%') {
        val = val / 100;
      } else if (t.value === '!') {
        val = factorial(val);
      }
    }
    return val;
  }

  private parsePrimary(): number {
    const t = this.peek();
    if (!t) {
      throw new Error('Unexpected end of expression');
    }

    if (t.type === 'number') {
      this.consume();
      return t.value;
    }

    if (t.type === 'lparen') {
      this.consume();
      const val = this.parseAddSub();
      const closing = this.peek();
      if (!closing || closing.type !== 'rparen') {
        throw new Error('Missing closing parenthesis ")"');
      }
      this.consume();
      return val;
    }

    if (t.type === 'ident') {
      this.consume();
      const name = t.value;

      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (name === 'ans') return this.options.ans;

      if (!FUNCTIONS.has(name)) {
        throw new Error(`Unknown function or constant "${name}"`);
      }

      const next = this.peek();
      let arg: number;
      const extraArgs: number[] = [];

      if (next && next.type === 'lparen') {
        this.consume();
        arg = this.parseAddSub();
        while (this.peek()?.type === 'comma') {
          this.consume();
          extraArgs.push(this.parseAddSub());
        }
        const close = this.peek();
        if (!close || close.type !== 'rparen') {
          throw new Error(`Missing ")" after ${name}(...)`);
        }
        this.consume();
      } else {
        // Allow shorthand like sqrt 9 or sin 30
        arg = this.parseUnary();
      }

      return this.applyFunction(name, arg, extraArgs);
    }

    throw new Error('Invalid expression syntax');
  }

  private applyFunction(name: string, x: number, extra: number[]): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const fromRad = (rad: number) => (rad * 180) / Math.PI;
    const isDeg = this.options.angleMode === 'DEG';

    switch (name) {
      case 'sin':
        return Math.sin(isDeg ? toRad(x) : x);
      case 'cos':
        return Math.cos(isDeg ? toRad(x) : x);
      case 'tan': {
        const rad = isDeg ? toRad(x) : x;
        const cosVal = Math.cos(rad);
        if (Math.abs(cosVal) < 1e-15) {
          throw new Error('Tangent undefined at 90° / π/2');
        }
        return Math.tan(rad);
      }
      case 'asin': {
        if (x < -1 || x > 1) throw new Error('asin domain is [-1, 1]');
        const r = Math.asin(x);
        return isDeg ? fromRad(r) : r;
      }
      case 'acos': {
        if (x < -1 || x > 1) throw new Error('acos domain is [-1, 1]');
        const r = Math.acos(x);
        return isDeg ? fromRad(r) : r;
      }
      case 'atan': {
        const r = Math.atan(x);
        return isDeg ? fromRad(r) : r;
      }
      case 'sqrt':
        if (x < 0) throw new Error('Cannot take square root of negative number');
        return Math.sqrt(x);
      case 'cbrt':
        return Math.cbrt(x);
      case 'log':
        if (x <= 0) throw new Error('log domain must be > 0');
        return Math.log10(x);
      case 'ln':
        if (x <= 0) throw new Error('ln domain must be > 0');
        return Math.log(x);
      case 'exp':
        return Math.exp(x);
      case 'abs':
        return Math.abs(x);
      case 'round':
        return Math.round(x);
      case 'floor':
        return Math.floor(x);
      case 'ceil':
        return Math.ceil(x);
      case 'pow':
        return Math.pow(x, extra[0] ?? 1);
      case 'min':
        return Math.min(x, ...extra);
      case 'max':
        return Math.max(x, ...extra);
      default:
        throw new Error(`Unsupported function "${name}"`);
    }
  }
}

export function evaluateMathExpression(
  expression: string,
  options: EvalOptions
): number {
  const tokens = tokenize(expression);
  const parser = new Parser(tokens, options);
  return parser.parse();
}

export function formatCalculatorNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  if (Math.abs(value) >= 1e13 || (Math.abs(value) > 0 && Math.abs(value) < 1e-9)) {
    return value.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(value.toPrecision(12));
  return rounded.toLocaleString('en-US', {
    maximumFractionDigits: 10,
  });
}
