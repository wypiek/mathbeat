// The formula engine: turns math notation into a fast function of x.
//
//   y = piecewise(v < 0.88, M(j), 0/0)/7.79
//   v = mod(2 · x, 1)
//   M(i) = mod(i · 5, 12)
//   j = floor(2 · x)
//
// The text is parsed into a syntax tree, and JavaScript is generated only from that tree. The user's text
// itself never reaches `new Function`, so opening somebody's link can't run arbitrary code.

export class FormulaError extends Error {
	constructor(message, pos = 0) {
		super(message);
		this.name = 'FormulaError';
		this.pos = pos;
	}
}

// Limit of repeated steps (recursive calls, sum and prod terms) for a single point of the graph
const STEP_LIMIT = 100000;

// ---[ BUILT-IN FUNCTIONS ]---

const gammaCoefs = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
	12.507343278686905, -.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

function gamma(z) {
	if(z < .5) {
		return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
	}
	z--;
	let sum = .99999999999980993;
	for(let i = 0; i < 8; ++i) {
		sum += gammaCoefs[i] / (z + i + 1);
	}
	const t = z + 7.5;
	return Math.sqrt(2 * Math.PI) * t ** (z + .5) * Math.exp(-t) * sum;
}

function factorial(n) {
	if(n >= 0 && n <= 170 && Number.isInteger(n)) {
		let res = 1;
		for(let i = 2; i <= n; ++i) {
			res *= i;
		}
		return res;
	}
	return n < 0 && Number.isInteger(n) ? NaN : gamma(n + 1);
}

// The result has the sign of the divisor, as in math: mod(-1, 8) = 7
const mod = (a, b) => (a % b + b) % b;

function gcd(a, b) {
	a = Math.abs(Math.round(a));
	b = Math.abs(Math.round(b));
	if(!isFinite(a + b)) {
		return NaN;
	}
	while(b) {
		[a, b] = [b, a % b];
	}
	return a;
}

// Repeatable random number from 0 to 1 for any real n
function random(n) {
	const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453123;
	return s - Math.floor(s);
}

// Smooth random curve from 0 to 1, passing through random(n) at every whole n
function noise(n) {
	const i = Math.floor(n);
	const f = n - i;
	const a = random(i);
	return a + (random(i + 1) - a) * f * f * (3 - 2 * f);
}

// Move the binary digits: shift(x, 3) is x << 3, and shift(x, -3) is x >> 3
const shift = (a, n) => Math.floor(Math.floor(a) * 2 ** Math.floor(n));

// Bitwise operation on whole numbers, not limited to 32 bits
const bitwise = fn => (a, b) => {
	a = Math.floor(a);
	b = Math.floor(b);
	return a === (a | 0) && b === (b | 0) ? Number(fn(a, b)) :
		isFinite(a) && isFinite(b) ? Number(fn(BigInt(a), BigInt(b))) : NaN;
};

// Dictionaries have no prototype, so that names like "constructor" are not found there
const dictionary = obj => Object.assign(Object.create(null), obj);

// name: [function, minimum of arguments, maximum of arguments]
export const builtins = dictionary({
	abs: [Math.abs, 1, 1],
	acos: [Math.acos, 1, 1],
	acosh: [Math.acosh, 1, 1],
	asin: [Math.asin, 1, 1],
	asinh: [Math.asinh, 1, 1],
	atan: [(a, b) => b === undefined ? Math.atan(a) : Math.atan2(a, b), 1, 2],
	atan2: [Math.atan2, 2, 2],
	atanh: [Math.atanh, 1, 1],
	bitand: [bitwise((a, b) => a & b), 2, 2],
	bitor: [bitwise((a, b) => a | b), 2, 2],
	bitxor: [bitwise((a, b) => a ^ b), 2, 2],
	cbrt: [Math.cbrt, 1, 1],
	ceil: [Math.ceil, 1, 1],
	clamp: [(a, min, max) => Math.max(min, Math.min(max, a)), 3, 3],
	cos: [Math.cos, 1, 1],
	cosh: [Math.cosh, 1, 1],
	cot: [a => 1 / Math.tan(a), 1, 1],
	csc: [a => 1 / Math.sin(a), 1, 1],
	exp: [Math.exp, 1, 1],
	floor: [Math.floor, 1, 1],
	frac: [a => a - Math.floor(a), 1, 1],
	gamma: [gamma, 1, 1],
	gcd: [gcd, 2, 2],
	hypot: [Math.hypot, 1, Infinity],
	lcm: [(a, b) => Math.abs(Math.round(a) * Math.round(b)) / gcd(a, b), 2, 2],
	ln: [Math.log, 1, 1],
	log: [(a, base) => base === undefined ? Math.log10(a) : Math.log(a) / Math.log(base), 1, 2],
	log10: [Math.log10, 1, 1],
	log2: [Math.log2, 1, 1],
	max: [Math.max, 1, Infinity],
	min: [Math.min, 1, Infinity],
	mod: [mod, 2, 2],
	ncr: [(n, r) => Math.round(factorial(n) / (factorial(r) * factorial(n - r))), 2, 2],
	noise: [noise, 1, 1],
	npr: [(n, r) => Math.round(factorial(n) / factorial(n - r)), 2, 2],
	random: [random, 1, 1],
	round: [Math.round, 1, 1],
	sec: [a => 1 / Math.cos(a), 1, 1],
	shift: [shift, 2, 2],
	sign: [Math.sign, 1, 1],
	sin: [Math.sin, 1, 1],
	sinh: [Math.sinh, 1, 1],
	sqrt: [Math.sqrt, 1, 1],
	tan: [Math.tan, 1, 1],
	tanh: [Math.tanh, 1, 1],
	trunc: [Math.trunc, 1, 1]
});

export const aliases = dictionary({
	arccos: 'acos',
	arcosh: 'acosh',
	arcsin: 'asin',
	arsinh: 'asinh',
	arctan: 'atan',
	artanh: 'atanh',
	ceiling: 'ceil',
	cosec: 'csc',
	cotan: 'cot',
	fract: 'frac',
	int: 'trunc',
	nCr: 'ncr',
	nPr: 'npr',
	rand: 'random',
	sgn: 'sign',
	tg: 'tan'
});

export const constants = dictionary({
	e: Math.E,
	inf: Infinity,
	infinity: Infinity,
	nan: NaN,
	phi: (1 + Math.sqrt(5)) / 2,
	pi: Math.PI,
	tau: 2 * Math.PI,
	undefined: NaN,
	π: Math.PI,
	τ: 2 * Math.PI,
	φ: (1 + Math.sqrt(5)) / 2,
	'∞': Infinity
});

// Special forms: their arguments are not simply calculated beforehand
export const specialForms = ['piecewise', 'if', 'sum', 'prod', 'length'];

// Definitions with a special meaning
export const outputNames = ['y', 'f0', 'vol'];

// ---[ TOKENIZER ]---

const superscripts = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9, '⁻': '-' };
const symbols = {
	'·': '*',
	'•': '*',
	'∙': '*',
	'⋅': '*',
	'×': '*',
	'∗': '*',
	'✕': '*',
	'÷': '/',
	'∕': '/',
	'⁄': '/',
	'−': '-',
	'–': '-',
	'—': '-',
	'‐': '-',
	'‑': '-',
	'﹣': '-',
	'≤': '<=',
	'⩽': '<=',
	'≥': '>=',
	'⩾': '>=',
	'≠': '!=',
	'√': 'sqrt',
	'∑': 'sum',
	'∏': 'prod',
	'˄': '^',
	ˆ: '^'
};
const identStart = /[\p{L}_∞]/u;
const identPart = /[\p{L}\p{N}_'′]/u;
const standalone = /[π∞]/;

// Full-width characters are often produced by the text recognition and Asian keyboards: （ ） ， ＞ ＝ １
function toHalfWidth(ch) {
	const code = ch.charCodeAt(0);
	return code >= 0xFF01 && code <= 0xFF5E ? String.fromCharCode(code - 0xFEE0) : ch === '　' ? ' ' :
		ch === '、' ? ',' : ch;
}

function normalizeName(name) {
	// Subscript digits: y₁ is the same as y1. The Greek letters are the same as ∑ and ∏
	return name === 'Σ' ? 'sum' : name === 'Π' ? 'prod' : name.replace(/[₀-₉]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x2080 + 48));
}

export function tokenize(code) {
	const tokens = [];
	const add = (type, value, pos, end) => tokens.push({ type, value, pos, end });
	const len = code.length;
	let i = 0;
	while(i < len) {
		const pos = i;
		const ch = toHalfWidth(code[i]);
		const next = i + 1 < len ? toHalfWidth(code[i + 1]) : '';
		if(ch === '\n' || ch === ';') {
			add(ch === ';' ? ';' : 'newline', ch, pos, ++i);
			continue;
		}
		// Whitespaces, invisible characters and the replacement characters left after a bad copy
		if(/[\s\u200b-\u200f\u2060-\u2064\ufeff\ufffc-\uffff]/.test(ch)) {
			i++;
			continue;
		}
		if(ch === '#' || ch === '/' && next === '/') {
			while(i < len && code[i] !== '\n') {
				i++;
			}
			continue;
		}
		if(/[0-9]/.test(ch) || ch === '.' && /[0-9]/.test(next)) {
			let text = '';
			while(i < len && /[0-9.]/.test(toHalfWidth(code[i]))) {
				text += toHalfWidth(code[i++]);
			}
			// Exponent: 1e5, 1E-5. But 2e is 2 · e
			const exp = /^[eE][+-]?[0-9]+(?![\p{L}_])/u.exec(code.slice(i, i + 12));
			if(exp) {
				text += exp[0];
				i += exp[0].length;
			}
			if(isNaN(+text)) {
				throw new FormulaError(`"${ text }" is not a number`, pos);
			}
			add('number', +text, pos, i);
			continue;
		}
		if(identStart.test(ch) && !(ch in symbols)) {
			let text = '';
			while(i < len && (identPart.test(toHalfWidth(code[i])) || code[i] === '∞')) {
				// π and ∞ are always separate: 2πx
				if(code[i] in superscripts || text && standalone.test(text + code[i])) {
					break;
				}
				text += toHalfWidth(code[i++]);
			}
			add('name', normalizeName(text), pos, i);
			continue;
		}
		if(ch in superscripts) {
			let text = '';
			while(i < len && code[i] in superscripts) {
				text += superscripts[code[i++]];
			}
			if(isNaN(+text) || text === '') {
				throw new FormulaError('Wrong power', pos);
			}
			add('power', +text, pos, i);
			continue;
		}
		let op = symbols[ch] || ch;
		i++;
		if('<>=!*'.includes(ch) && next) {
			const pair = ch + next;
			if(pair === '<=' || pair === '>=' || pair === '==' || pair === '!=' || pair === '<>' || pair === '**') {
				op = pair === '<>' ? '!=' : pair === '**' ? '^' : pair;
				i++;
			}
		}
		if((op === '>' || op === '<') && code[i] === op) {
			throw new FormulaError(`Write shift(a, ${ op === '>' ? '−' : '' }b) instead of a ${ op + op } b`, pos);
		}
		if(op === 'sqrt' || op === 'sum' || op === 'prod') {
			add('name', op, pos, i);
			tokens[tokens.length - 1].isRadical = op === 'sqrt';
			continue;
		}
		if(!['+', '-', '*', '/', '^', '%', '!', '<', '>', '=', '<=', '>=', '==', '!=', '(', ')', '[', ']', '{', '}',
			',', ':', '|', '⌊', '⌋', '⌈', '⌉'].includes(op)
		) {
			throw new FormulaError(ch === '&' ? 'Write bitand(a, b) instead of a & b' :
				`Unexpected symbol "${ ch }"`, pos);
		}
		add('op', op, pos, i);
	}
	return tokens;
}

// ---[ PARSER ]---

const openBrackets = { '(': ')', '[': ']', '{': '}', '⌊': '⌋', '⌈': '⌉' };
const closeBrackets = Object.values(openBrackets);
// An operator at the end or at the beginning of a line joins two lines
const joinOperators = ['+', '-', '*', '/', '^', '%', '<', '>', '=', '<=', '>=', '==', '!=', ',', ':'];

// Split tokens into definitions. Line breaks inside the brackets are ignored, so that long formulas can be wrapped
function splitStatements(tokens) {
	const statements = [];
	const stack = [];
	let current = [];
	const flush = () => {
		if(current.length) {
			statements.push(current);
		}
		current = [];
	};
	for(let i = 0, len = tokens.length; i < len; ++i) {
		const token = tokens[i];
		if(token.type === ';' && !stack.length) {
			flush();
			continue;
		}
		if(token.type === 'newline') {
			if(stack.length) {
				continue;
			}
			const prev = current[current.length - 1];
			const next = tokens.slice(i + 1).find(t => t.type !== 'newline');
			const isJoined = prev?.type === 'op' && joinOperators.includes(prev.value) ||
				next?.type === 'op' && joinOperators.includes(next.value);
			if(!isJoined) {
				flush();
			}
			continue;
		}
		if(token.type === 'op') {
			if(token.value in openBrackets) {
				stack.push(token);
			} else if(closeBrackets.includes(token.value)) {
				const open = stack.pop();
				if(!open) {
					throw new FormulaError(`Extra "${ token.value }"`, token.pos);
				}
				if(openBrackets[open.value] !== token.value) {
					throw new FormulaError(`Expected "${ openBrackets[open.value] }" but found "${
						token.value }"`, token.pos);
				}
			}
		}
		current.push(token);
	}
	if(stack.length) {
		const open = stack[stack.length - 1];
		throw new FormulaError(`"${ open.value }" is never closed`, open.pos);
	}
	flush();
	return statements;
}

class Parser {
	constructor(tokens, functionNames) {
		this.tokens = tokens;
		this.functionNames = functionNames; // Names defined by user as functions
		this.idx = 0;
		this.absDepth = 0; // Depth of |x| brackets
	}
	get token() {
		return this.tokens[this.idx];
	}
	error(message, token = this.token) {
		throw new FormulaError(message, token ? token.pos : this.tokens[this.tokens.length - 1].end);
	}
	expect(value) {
		if(!this.is(value)) {
			this.error(`Expected "${ value }"${ this.token ? ` but found "${ this.token.value }"` : '' }`);
		}
		this.idx++;
	}
	is(...values) {
		const { token } = this;
		return token?.type === 'op' && values.includes(token.value);
	}
	skip(value) {
		if(this.is(value)) {
			this.idx++;
			return true;
		}
		return false;
	}

	// a < b, and chains like 0 < x < 5
	comparison() {
		let left = this.additive();
		let result = null;
		while(this.is('<', '>', '<=', '>=', '=', '==', '!=')) {
			const { value: op, pos } = this.token;
			this.idx++;
			const right = this.additive();
			const node = { type: 'compare', op: op === '=' ? '==' : op, left, right, pos };
			result = result ? { type: 'and', left: result, right: node, pos } : node;
			left = right;
		}
		return result || left;
	}
	additive() {
		let left = this.term();
		while(this.is('+', '-')) {
			const { value: op, pos } = this.token;
			this.idx++;
			left = { type: 'binary', op, left, right: this.term(), pos };
		}
		return left;
	}
	term() {
		let left = this.unary();
		while(this.token) {
			const { pos, type, value } = this.token;
			if(this.is('*', '/', '%')) {
				this.idx++;
				left = { type: 'binary', op: value, left, right: this.unary(), pos };
				continue;
			}
			// Implicit multiplication: 2x, 3(x + 1), (x + 1)(x − 1), 2|x|
			const isOperand = type === 'number' || type === 'name' || type === 'op' &&
				(value === '(' || value === '⌊' || value === '⌈' || value === '|' && !this.absDepth);
			if(!isOperand) {
				break;
			}
			if(type === 'number') {
				this.error(`Expected an operator before "${ value }"`);
			}
			left = { type: 'binary', op: '*', left, right: this.power(), pos };
		}
		return left;
	}
	unary() {
		const { token } = this;
		if(this.skip('-')) {
			return { type: 'negate', value: this.unary(), pos: token.pos };
		}
		if(this.skip('+')) {
			return this.unary();
		}
		return this.power();
	}
	power() {
		const base = this.postfix();
		const { token } = this;
		if(this.skip('^')) {
			return { type: 'binary', op: '^', left: base, right: this.unary(), pos: token.pos };
		}
		return base;
	}
	postfix() {
		let node = this.primary();
		while(this.token) {
			const { pos, type, value } = this.token;
			if(type === 'power') { // x²
				this.idx++;
				node = { type: 'binary', op: '^', left: node, right: { type: 'number', value, pos }, pos };
			} else if(this.is('!')) {
				this.idx++;
				node = { type: 'call', name: '!', args: [node], pos };
			} else if(this.is('[')) {
				this.idx++;
				const index = this.nested(() => this.comparison());
				this.expect(']');
				node = { type: 'index', list: node, index, pos };
			} else {
				break;
			}
		}
		return node;
	}
	args(close) {
		const args = [];
		if(this.skip(close)) {
			return args;
		}
		do {
			args.push(this.nested(() => this.comparison()));
		} while(this.skip(','));
		this.expect(close);
		return args;
	}
	// Parse the content of brackets, where the |x| can be started anew
	nested(fn) {
		const depth = this.absDepth;
		this.absDepth = 0;
		const res = fn();
		this.absDepth = depth;
		return res;
	}
	primary() {
		const { token } = this;
		if(!token) {
			this.error('Unexpected end of the formula');
		}
		const { pos, type, value } = token;
		this.idx++;
		if(type === 'number') {
			return { type: 'number', value, pos };
		}
		if(type === 'name') {
			return this.name(token);
		}
		switch(value) {
		case '(': {
			const node = this.nested(() => this.comparison());
			if(this.is(',')) {
				this.error('Unexpected ","');
			}
			this.expect(')');
			return node;
		}
		case '[': return { type: 'list', items: this.args(']'), pos };
		case '{': return this.nested(() => this.braces(pos));
		case '|': {
			this.absDepth++;
			const node = this.comparison();
			this.absDepth--;
			this.expect('|');
			return { type: 'call', name: 'abs', args: [node], isBuiltin: true, pos };
		}
		case '⌊':
		case '⌈': {
			const node = this.nested(() => this.comparison());
			this.expect(openBrackets[value]);
			return { type: 'call', name: value === '⌊' ? 'floor' : 'ceil', args: [node], isBuiltin: true, pos };
		}
		}
		this.idx--;
		return this.error(`Unexpected "${ value }"`);
	}
	// {x < 0: −x, x < 5: 1, x}
	braces(pos) {
		const args = [];
		do {
			args.push(this.comparison());
			if(this.skip(':')) {
				args.push(this.comparison());
			} else {
				break;
			}
		} while(this.skip(','));
		this.expect('}');
		return { type: 'call', name: 'piecewise', args, isBuiltin: true, pos };
	}
	name({ isRadical, pos, value: name }) {
		const isUserFunction = this.functionNames.has(name);
		if(isRadical && !this.is('(')) {
			return { type: 'call', name, args: [this.power()], isBuiltin: true, pos }; // √2
		}
		const isFunction = isUserFunction || name in builtins || name in aliases ||
			specialForms.includes(name) || /^log_\d+$/.test(name);
		if(isFunction && !this.definedVariables.has(name)) {
			// sin²(x) and sin^2(x)
			const isCaret = this.is('^') && this.tokens[this.idx + 1]?.type === 'number';
			const powerIdx = this.idx + (isCaret ? 1 : 0);
			if(!isUserFunction && (isCaret || this.token?.type === 'power') &&
				this.tokens[powerIdx + 1]?.value === '('
			) {
				const { value } = this.tokens[powerIdx];
				this.idx = powerIdx + 2;
				return {
					type: 'binary',
					op: '^',
					left: { type: 'call', name, args: this.args(')'), pos },
					right: { type: 'number', value, pos },
					pos
				};
			}
			if(!this.is('(')) {
				this.error(`"${ name }" is a function and needs brackets: ${ name }(…)`, { pos });
			}
			this.idx++;
			if(!isUserFunction && (name === 'sum' || name === 'prod')) {
				return this.series(name, pos);
			}
			return { type: 'call', name, args: this.args(')'), pos };
		}
		if(this.is('(') && name !== 'x' && !(name in constants) && !this.definedVariables.has(name)) {
			const names = [...this.definedVariables, ...this.functionNames];
			this.error(`"${ name }" is not defined${ getHint(name, names, true) }`, { pos });
		}
		return { type: 'name', name, pos };
	}
	// sum(n, 1, 8, sin(n·x)/n)
	series(name, pos) {
		const { token } = this;
		if(token?.type !== 'name' || this.tokens[this.idx + 1]?.value !== ',') {
			this.error(`${ name } is written as ${ name }(n, 1, 8, expression)`, { pos });
		}
		this.idx += 2;
		// The counter hides everything with the same name
		const isAdded = !this.definedVariables.has(token.value);
		this.definedVariables.add(token.value);
		const args = this.args(')');
		if(isAdded) {
			this.definedVariables.delete(token.value);
		}
		if(args.length !== 3) {
			this.error(`${ name } is written as ${ name }(n, 1, 8, expression)`, { pos });
		}
		return { type: 'series', name, variable: token.value, from: args[0], to: args[1], body: args[2], pos };
	}
}

// Check that the words differ only by one typo: a wrong, missed, extra or swapped letter
function isSimilar(a, b) {
	let start = 0;
	while(start < a.length && a[start] === b[start]) {
		start++;
	}
	const [restA, restB] = [a.slice(start), b.slice(start)];
	return restA.slice(1) === restB || restA === restB.slice(1) || restA.slice(1) === restB.slice(1) ||
		restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
}

// Suggest what could be meant by an unknown name. Here "names" are defined by the user
function getHint(name, names, isCall) {
	if(name === 't') {
		return '. Did you mean x?';
	}
	const sameName = [...names, 'x', ...Object.keys(constants), ...isCall ? Object.keys(builtins) : []].find(
		known => known.toLowerCase() === name.toLowerCase());
	if(sameName) {
		return `. Did you mean ${ sameName }?`;
	}
	// A missed multiplication sign: "xy", "ab"
	const isKnown = part => part === 'x' || names.includes(part) || part in constants;
	for(let i = 1; i < name.length; ++i) {
		const parts = [name.slice(0, i), name.slice(i)];
		if(parts.every(isKnown)) {
			return `. Did you mean ${ parts.join(' · ') }?`;
		}
	}
	if(name.length > 1) {
		const known = isCall ? [...names, ...Object.keys(builtins), ...specialForms, ...Object.keys(aliases)] : names;
		const similarName = known.find(word => word.length > 1 && isSimilar(name.toLowerCase(), word.toLowerCase()));
		if(similarName) {
			return `. Did you mean ${ similarName }?`;
		}
	}
	return '';
}

// Split "name = …" and "name(a, b) = …" into parts. A line without "=" is considered to be the y
function parseHead(tokens) {
	const isOp = (idx, value) => tokens[idx]?.type === 'op' && tokens[idx].value === value;
	const { pos, type, value: name } = tokens[0];
	if(type === 'name') {
		if(isOp(1, '=')) {
			return { body: tokens.slice(2), name, params: null, pos };
		}
		if(isOp(1, '(')) {
			const params = [];
			let idx = 2;
			while(tokens[idx]?.type === 'name') {
				params.push(tokens[idx++].value);
				if(!isOp(idx, ',')) {
					break;
				}
				idx++;
			}
			if(params.length && isOp(idx, ')') && isOp(idx + 1, '=')) {
				if(new Set(params).size !== params.length) {
					throw new FormulaError(`Repeated argument in ${ name }(…)`, pos);
				}
				return { body: tokens.slice(idx + 2), name, params, pos };
			}
		}
	}
	return { body: tokens, name: null, params: null, pos };
}

export function parse(code) {
	const definitions = new Map();
	const heads = splitStatements(tokenize(code)).map(parseHead);
	const functionNames = new Set();
	const variableNames = new Set();
	for(const { name, params } of heads) {
		if(name) {
			(params ? functionNames : variableNames).add(name);
		}
	}
	const expressions = [];
	for(const head of heads) {
		const { body, name, params, pos } = head;
		if(!body.length) {
			throw new FormulaError(`Nothing is written after "${ name } ="`, pos);
		}
		const parser = new Parser(body, functionNames);
		// A variable or an argument hides the built-in function with the same name
		parser.definedVariables = new Set([...variableNames, ...params || []]);
		for(const functionName of functionNames) {
			if(!params?.includes(functionName)) {
				parser.definedVariables.delete(functionName);
			}
		}
		const node = parser.comparison();
		if(parser.token) {
			parser.error(`Unexpected "${ parser.token.value }"`);
		}
		if(!name) {
			expressions.push({ name: 'y', params: null, body: node, pos });
			continue;
		}
		if(name === 'x' && !params) {
			throw new FormulaError('x is the position of the ball, it can\'t be redefined', pos);
		}
		if(definitions.has(name)) {
			throw new FormulaError(`"${ name }" is defined twice`, pos);
		}
		definitions.set(name, { name, params, body: node, pos });
	}
	if(expressions.length) {
		if(definitions.has('y') || expressions.length > 1) {
			throw new FormulaError('This line has no name. Write it as: name = …',
				expressions[definitions.has('y') ? 0 : 1].pos);
		}
		definitions.set('y', expressions[0]);
	}
	return definitions;
}

// ---[ COMPILER ]---

// Collect names used in the syntax tree, except for the local ones
function collectNames(node, locals, names) {
	switch(node.type) {
	case 'name':
		if(!locals.includes(node.name)) {
			names.add(node.name);
		}
		break;
	case 'call':
		if(!node.isBuiltin) {
			names.add(node.name);
		}
		node.args.forEach(arg => collectNames(arg, locals, names));
		break;
	case 'series':
		collectNames(node.from, locals, names);
		collectNames(node.to, locals, names);
		collectNames(node.body, [...locals, node.variable], names);
		break;
	case 'list':
		node.items.forEach(item => collectNames(item, locals, names));
		break;
	case 'index':
		collectNames(node.list, locals, names);
		collectNames(node.index, locals, names);
		break;
	case 'negate':
		collectNames(node.value, locals, names);
		break;
	case 'binary':
	case 'compare':
	case 'and':
		collectNames(node.left, locals, names);
		collectNames(node.right, locals, names);
		break;
	}
	return names;
}

class Compiler {
	constructor(definitions) {
		this.definitions = definitions;
		this.ids = new Map(); // Safe JavaScript names for the user's names
		this.order = []; // Definitions sorted by dependency
		this.states = new Map();
		this.uses = new Map(); // Names used by each definition
		this.recursive = new Set();
	}

	// JavaScript name is made of a number, so user's names can't conflict with the language
	id(name) {
		if(!this.ids.has(name)) {
			this.ids.set(name, `u${ this.ids.size }`);
		}
		return this.ids.get(name);
	}

	isList({ name, type }) {
		if(type === 'name') {
			const definition = this.definitions.get(name);
			return !!definition && !definition.params && definition.body.type === 'list';
		}
		return type === 'list';
	}

	// Sort definitions, so that each one is calculated after everything it depends on
	visit(name, path) {
		const definition = this.definitions.get(name);
		const state = this.states.get(name);
		if(state === 'done') {
			return;
		}
		if(state === 'active') {
			const cycle = path.slice(path.indexOf(name));
			// Functions are allowed to call themselves and each other
			if(cycle.every(item => this.definitions.get(item).params)) {
				cycle.forEach(item => this.recursive.add(item));
				return;
			}
			throw new FormulaError(`"${ name }" is defined through itself: ${
				[...cycle, name].join(' → ') }`, definition.pos);
		}
		this.states.set(name, 'active');
		const used = collectNames(definition.body, definition.params || [], new Set());
		this.uses.set(name, used);
		for(const item of used) {
			if(this.definitions.has(item)) {
				this.visit(item, [...path, name]);
			}
		}
		this.states.set(name, 'done');
		this.order.push(definition);
	}

	// Definitions which don't depend on x are calculated only once
	isDependOnX(name) {
		const names = new Set([name]);
		for(const item of names) { // New items are added while iterating
			if(item === 'x') {
				return true;
			}
			this.uses.get(item)?.forEach(used => names.add(used));
		}
		return false;
	}

	number(value) {
		return Number.isNaN(value) ? 'NaN' : value === Infinity ? 'Infinity' :
			value < 0 ? `(${ value })` : `${ value }`;
	}

	// Generate a JavaScript expression returning a number
	expr(node, locals) {
		if(this.isList(node) && !(node.type === 'name' && locals.has(node.name))) {
			throw new FormulaError('A list can\'t be used here. Take an item from it: list[i]', node.pos);
		}
		switch(node.type) {
		case 'number': return this.number(node.value);
		case 'name': return this.name(node, locals);
		case 'negate': return `(-${ this.expr(node.value, locals) })`;
		case 'and': return `(${ this.expr(node.left, locals) }&${ this.expr(node.right, locals) })`;
		case 'compare': return this.compare(node, locals);
		case 'binary': {
			const left = this.expr(node.left, locals);
			const right = this.expr(node.right, locals);
			switch(node.op) {
			case '%': return `mod(${ left },${ right })`;
			case '^': return node.right.type === 'number' && node.right.value === 2 && node.left.type === 'name' ?
				`(${ left }*${ left })` : `pow(${ left },${ right })`;
			default: return `(${ left }${ node.op }${ right })`;
			}
		}
		case 'index': return this.index(node, locals);
		case 'series': return this.series(node, locals);
		case 'call': return this.call(node, locals);
		}
		throw new FormulaError('Unknown expression', node.pos);
	}

	compare({ left, op, right }, locals) {
		const l = this.expr(left, locals);
		const r = this.expr(right, locals);
		return `(${ l }${ op === '==' ? '===' : op === '!=' ? '!==' : op }${ r }?1:0)`;
	}

	name({ name, pos }, locals) {
		if(locals.has(name)) {
			return locals.get(name);
		}
		if(name === 'x') {
			return 'x';
		}
		const definition = this.definitions.get(name);
		if(definition) {
			if(definition.params) {
				throw new FormulaError(`"${ name }" is a function and needs brackets: ${ name }(…)`, pos);
			}
			return this.id(name);
		}
		if(name in constants) {
			return this.number(constants[name]);
		}
		throw new FormulaError(`"${ name }" is not defined${ getHint(name, [...this.definitions.keys()]) }`, pos);
	}

	list(node, locals) {
		if(node.type === 'name') {
			return this.id(node.name);
		}
		return `[${ node.items.map(item => this.expr(item, locals)).join(',') }]`;
	}

	// Items are counted from 0. There is silence outside the list
	index({ index, list, pos }, locals) {
		if(!this.isList(list) || list.type === 'name' && locals.has(list.name)) {
			throw new FormulaError('Only lists can be used with [ ]', pos);
		}
		return `item(${ this.list(list, locals) },${ this.expr(index, locals) })`;
	}

	series({ body, from, name, pos, to, variable }, locals) {
		if(this.isList(body)) {
			throw new FormulaError(`A list can't be used inside ${ name }`, pos);
		}
		const id = `s${ this.seriesCount = (this.seriesCount || 0) + 1 }`;
		const innerLocals = new Map(locals).set(variable, id);
		return `${ name }(${ this.expr(from, locals) },${ this.expr(to, locals) },${ id }=>${
			this.expr(body, innerLocals) })`;
	}

	call({ args, isBuiltin, name, pos }, locals) {
		const definition = isBuiltin ? null : this.definitions.get(name);
		if(definition) {
			const { length } = definition.params;
			if(args.length !== length) {
				throw new FormulaError(`${ name }(${ definition.params.join(', ') }) needs ${
					length } argument${ length > 1 ? 's' : '' }`, pos);
			}
			return `${ this.id(name) }(${ args.map(arg => this.expr(arg, locals)).join(',') })`;
		}
		switch(name) {
		case '!': return `factorial(${ this.expr(args[0], locals) })`;
		case 'piecewise':
		case 'if': return this.piecewise(args, locals, name, pos);
		case 'length':
			if(args.length !== 1 || !this.isList(args[0])) {
				throw new FormulaError('length(…) needs a list', pos);
			}
			return `${ this.list(args[0], locals) }.length`;
		}
		if(/^log_\d+$/.test(name)) {
			args = [...args, { type: 'number', value: +name.slice(4), pos }];
			name = 'log';
		}
		const realName = name in builtins ? name : aliases[name];
		const [, min, max] = builtins[realName];
		if(args.length < min || args.length > max) {
			throw new FormulaError(`${ name }(…) needs ${ max === Infinity ? `at least ${ min }` :
				min === max ? min : `${ min } or ${ max }` } argument${ max > 1 ? 's' : '' }`, pos);
		}
		return `${ realName }(${ args.map(arg => this.expr(arg, locals)).join(',') })`;
	}

	// piecewise(condition, value, condition, value, …, otherwise). Without "otherwise" there is silence
	piecewise(args, locals, name, pos) {
		if(args.length < 2) {
			throw new FormulaError(`${ name } is written as ${ name }(condition, value, otherwise)`, pos);
		}
		let str = '';
		let i = 0;
		for(; i + 1 < args.length; i += 2) {
			// NaN and 0 are considered false, everything else is true
			str += `${ this.expr(args[i], locals) }?${ this.expr(args[i + 1], locals) }:`;
		}
		return `(${ str }${ i < args.length ? this.expr(args[i], locals) : 'NaN' })`;
	}

	compile() {
		const { definitions } = this;
		// Find what to play: y, or y1, y2, … all together
		let outputs = ['y'];
		if(!definitions.has('y')) {
			outputs = [...definitions.keys()].filter(name => /^y_?\d+$/.test(name) && !definitions.get(name).params)
				.sort((a, b) => a.replace(/\D/g, '') - b.replace(/\D/g, ''));
			if(outputs.length > 16) {
				throw new FormulaError('Only 16 curves can be played together', definitions.get(outputs[16]).pos);
			}
			if(!outputs.length) {
				// f(x) = …
				const func = [...definitions.values()].find(({ params }) => params?.length === 1 && params[0] === 'x');
				if(!func) {
					const capital = definitions.get('Y');
					if(capital) {
						throw new FormulaError('Write y instead of Y', capital.pos);
					}
					throw new FormulaError(definitions.size ? 'There is no y. Write what to play: y = …' :
						'Write a formula, for example: y = sin(x)');
				}
				outputs = [func.name];
			}
		}

		// Calculate only the definitions which are needed
		const getVolumeName = name => 'vol' + name.replace(/\D/g, '');
		const volumes = outputs.map(name => {
			const volumeName = getVolumeName(name);
			return volumeName !== 'vol' && definitions.has(volumeName) ? volumeName : null;
		});
		const roots = [...outputs, ...volumes.filter(Boolean), ...['vol', 'f0'].filter(name => definitions.has(name))];
		roots.forEach(name => this.visit(name, []));

		// Check the unused definitions too, to show the errors in them
		const usedCount = this.order.length;
		for(const name of definitions.keys()) {
			this.visit(name, []);
		}

		const functionsCode = [];
		const constantsCode = [];
		const pointCode = [];
		this.order.forEach((definition, idx) => {
			const { body, name, params } = definition;
			const isUsed = idx < usedCount;
			if(params) {
				const locals = new Map(params.map((param, i) => [param, `p${ i }`]));
				if(this.isList(body) && !(body.type === 'name' && locals.has(body.name))) {
					throw new FormulaError('A function can\'t return a list', body.pos);
				}
				const code = `function ${ this.id(name) }(${ params.map((_, i) => `p${ i }`).join(',') }){${
					this.recursive.has(name) ? 'step(1);' : '' }return ${ this.expr(body, locals) }}`;
				if(isUsed) {
					functionsCode.push(code);
				}
				return;
			}
			const locals = new Map();
			const code = `${ this.id(name) }=${ body.type === 'list' ?
				this.list(body, locals) : this.expr(body, locals) };`;
			if(isUsed) {
				(this.isDependOnX(name) ? pointCode : constantsCode).push(code);
			}
		});

		// Get left and right values of each curve
		const isStereo = outputs.some(name => this.isList({ type: 'name', name }));
		const resultCode = outputs.map((name, i) => {
			const { body, params, pos } = definitions.get(name);
			if(params) {
				if(params.length !== 1) {
					throw new FormulaError(`Can't play ${ name } with ${ params.length } arguments`, pos);
				}
				return `out[${ i * 3 }]=out[${ i * 3 + 1 }]=+${ this.id(name) }(x);`;
			}
			if(body.type === 'list') {
				if(body.items.length !== 2) {
					throw new FormulaError(`${ name } must be a number, or a list of two: [left, right]`, body.pos);
				}
				return `out[${ i * 3 }]=${ this.id(name) }[0];out[${ i * 3 + 1 }]=${ this.id(name) }[1];`;
			}
			return `out[${ i * 3 }]=out[${ i * 3 + 1 }]=${ this.id(name) };`;
		}).join('');
		const getNumber = name => {
			if(this.isList({ type: 'name', name }) || definitions.get(name).params) {
				throw new FormulaError(`${ name } must be a number`, definitions.get(name).pos);
			}
			return this.id(name);
		};
		const hasCommonVolume = definitions.has('vol');
		const volumeCode = volumes.map((name, i) => `out[${ i * 3 + 2 }]=${
			[hasCommonVolume && getNumber('vol'), name && getNumber(name)].filter(Boolean).join('*') || '1'
		};`).join('');
		const baseCode = `out[${ outputs.length * 3 }]=${ definitions.has('f0') ? getNumber('f0') : 'NaN' };`;

		const names = this.order.filter(({ params }) => !params).map(({ name }) => this.id(name));
		const source = `"use strict";let x=0;${ names.length ? `let ${ names.join(',') };` : '' }${
			functionsCode.join('') }steps.count=0;${ constantsCode.join('') }return function(point,out){x=point;` +
			`steps.count=0;${ pointCode.join('') }${ resultCode }${ volumeCode }${ baseCode }}`;
		return { hasBase: definitions.has('f0'), isStereo, outputs, source };
	}
}

// Functions available for the generated code
function createRuntime() {
	const steps = { count: 0 };
	const step = count => {
		if((steps.count += count) > STEP_LIMIT) {
			throw new FormulaError(`Too many steps, more than ${ STEP_LIMIT } for a single point`);
		}
	};
	const runtime = {
		factorial,
		item(list, idx) {
			const value = list[Math.floor(idx)];
			return value === undefined ? NaN : value;
		},
		pow: Math.pow,
		prod(from, to, fn) {
			let res = 1;
			for(let i = Math.ceil(from); i <= to; ++i) {
				step(1);
				res *= fn(i);
			}
			return res;
		},
		step,
		steps,
		sum(from, to, fn) {
			let res = 0;
			for(let i = Math.ceil(from); i <= to; ++i) {
				step(1);
				res += fn(i);
			}
			return res;
		}
	};
	for(const name in builtins) {
		runtime[name] = builtins[name][0];
	}
	return runtime;
}

// Get a readable text of an error. The place is known only for errors in the text of the formula
export function getErrorText(err, code) {
	if(err instanceof RangeError) {
		return 'Too deep recursion';
	}
	if(!(err instanceof FormulaError)) {
		return err.message;
	}
	const { column, line } = getPlace(code, err.pos);
	return `${ err.message } (at line ${ line }, character ${ column })`;
}

// Convert a position in the text into "line 1, character 5"
export function getPlace(code, pos) {
	const lines = code.slice(0, pos).split('\n');
	return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/**
 * Compile the formula.
 * Returns { evaluate, hasBase, isStereo, outputs, size }, where evaluate(x, out) fills the `out` array:
 *   [left, right, volume] for each curve, then the base frequency f0 (NaN if it is not defined).
 * NaN means silence.
 */
export function compile(code) {
	const { hasBase, isStereo, outputs, source } = new Compiler(parse(code)).compile();
	const runtime = createRuntime();
	const names = Object.keys(runtime);
	const evaluate = new Function(...names, source)(...names.map(name => runtime[name]));
	return { evaluate, hasBase, isStereo, outputs, size: outputs.length * 3 + 1 };
}
