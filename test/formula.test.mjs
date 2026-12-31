import assert from 'node:assert/strict';
import test from 'node:test';
import { compile } from '../src/formula.mjs';

// Calculate y of the first curve
function calc(code, x = 0) {
	const { evaluate, size } = compile(code);
	const out = new Float64Array(size);
	evaluate(x, out);
	return out[0];
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${ a } != ${ b }`);
const fails = (code, regexp) => assert.throws(() => compile(code), regexp);

const videoFormula = `y = piecewise((M(k) > 0.5) · (late + (v < 0.88) + (abs(M(j + 1) − M(j)) < 0.5) > 0.5) > 0.5,
	M(k) − 3 + 2.5 · (late + (abs(M(k) − M(k − 1)) > 0.5) > 0.5) · exp(−18 · t), 0/0)/7.79
v = mod(2 · x, 1)
M(i) = mod(floor(piecewise(i < 8, 1721242628282828, i < 16, 1620242628282828, i <
	24, 1216192123210000, 1216192123210000)/10^(14 − 2 · mod(i, 8))), 100)
j = floor(2 · x) + 16
late = (j > 15.5)
b = mod(4 · x, 16)
slot = piecewise(b < 6, floor(b/2), b < 8, floor(b) − 3, 5)
st = piecewise(b < 6, 2 · floor(b/2), b < 8, floor(b), 8)
k = piecewise(late > 0.5, 8 · floor(j/8) + slot, j)
t = piecewise(late > 0.5, (b − st)/2, v)`;

test('formula 1/6 from the video', () => {
	const x = -5.3;
	near(calc('y = tan(x · abs(x)/4 − 4 · sin(x/2))/2', x),
		Math.tan(x * Math.abs(x) / 4 - 4 * Math.sin(x / 2)) / 2);
});

test('formula 2/6 from the video', () => {
	const note = x => calc(videoFormula, x) * 7.79 + 3;
	// Notes at the end of each step, where the pitch slide has almost faded out
	const close = (x, value) => assert.ok(Math.abs(note(x) - value) < .01, `x=${ x }: ${ note(x) } != ${ value }`);
	[17, 21, 24, 26, 28, 28, 28, 28, 16, 20, 24, 26, 28, 28, 28, 28].forEach((value, i) =>
		close(-8 + i / 2 + .4, value));
	// Pauses between different notes, no pauses between the same ones
	assert.ok(isNaN(note(-7.51)));
	close(-5.51, 28);
	// The second part has another rhythm: 2 2 2 1 1 8
	[[.4, 12], [.9, 16], [1.4, 19], [1.7, 21], [1.99, 23], [3.9, 21], [4.4, 12]].forEach(([x, value]) =>
		assert.ok(Math.abs(note(x) - value) < .1, `x=${ x }: ${ note(x) } != ${ value }`));
	near(calc(videoFormula, -8), (17 - 3 + 2.5) / 7.79);
});

test('text with full-width characters and lost signs, as copied from a screenshot', () => {
	near(calc('y＝piecewise（（x ＞ 0.5），\nexp（-18・x），0/0）/7.79'.replace('・', '•'), 1), Math.exp(-18) / 7.79);
	near(calc('y = floor(2 \ufffe x) + 16', 1.7), 19);
});

test('priority of operators', () => {
	near(calc('-x^2', 3), -9);
	near(calc('2^3^2'), 512);
	near(calc('2^-1'), .5);
	near(calc('1 - 2 - 3'), -4);
	near(calc('1/2x', 4), 2);
	near(calc('2x^2', 3), 18);
	near(calc('x² + x³', 2), 12);
	near(calc('8 - 2 · 3/6'), 7);
	near(calc('late + (x < 1) > 0.5\nlate = 0'), 1);
	near(calc('-7 % 4'), 1); // −(7) mod 4: the sign belongs to 7
	near(calc('5!'), 120);
	near(calc('-3!'), -6);
});

test('implicit multiplication and brackets', () => {
	near(calc('(x + 1)(x - 1)', 3), 8);
	near(calc('2sin(x)', 1), 2 * Math.sin(1));
	near(calc('2πx', 1), 2 * Math.PI);
	near(calc('k(x + 1)\nk = 5', 1), 10);
	near(calc('|x - 5|·|x|', 2), 6);
	near(calc('2|x||x|', -3), 18);
	near(calc('||x| - 5|', -3), 2);
	near(calc('⌊x⌋ + ⌈x⌉', 2.5), 5);
	near(calc('√x + √(x + 7)', 9), 7);
	near(calc('sin²(x) + cos^2(x)', 1.3), 1);
});

test('conditions', () => {
	near(calc('{x < 0: -x, x < 5: 1, 7}', -3), 3);
	near(calc('{x < 0: -x, x < 5: 1, 7}', 3), 1);
	near(calc('{x < 0: -x, x < 5: 1, 7}', 9), 7);
	assert.ok(isNaN(calc('piecewise(x < 0, 1)', 1)));
	near(calc('1 < x < 5', 3), 1);
	near(calc('1 < x < 5', 6), 0);
	near(calc('if(x = 3, 1, 2)', 3), 1);
	near(calc('x ≠ 3 ', 3), 0);
	near(calc('(x ≥ 3) + (x ≤ 3) + (x >= 4)', 3), 2);
});

test('functions', () => {
	near(calc('mod(x, 8)', -1), 7);
	near(calc('log(1000) + ln(e) + log2(8) + log_3(9) + log(8, 2)'), 12);
	near(calc('sum(n, 1, 4, n·x) + prod(n, 1, 4, n)', 2), 44);
	near(calc('Σ(n, 1, 3, sum(m, 1, n, m))'), 10);
	near(calc('gcd(12, 18) + lcm(4, 6) + ncr(5, 2) + npr(5, 2)'), 48);
	near(calc('bitand(x, shift(x, -8))', 70000), 70000 & 70000 >> 8);
	near(calc('bitxor(x, 1)', 2 ** 40), 2 ** 40 + 1);
	near(calc('fact(5)\nfact(n) = piecewise(n < 2, 1, n · fact(n - 1))'), 120);
	near(calc('even(7) + 2odd(7)\neven(n) = if(n = 0, 1, odd(n - 1))\nodd(n) = if(n = 0, 0, even(n - 1))'), 2);
	near(calc('f(x) = x^2', 5), 25);
	near(calc('y(x) = x + 1', 5), 6);
	near(calc('min(3, x, 2) + max(1, 2)', 5), 4);
	near(calc('gamma(5) + 0.5!'), 24 + Math.sqrt(Math.PI) / 2);
});

test('user names hide the built-in ones', () => {
	near(calc('e = 5\ny = e + x', 1), 6);
	near(calc('mod(a, b) = a + b\ny = mod(1, 2)'), 3);
	near(calc('sum(n, 1, 3, n(2))\nn(a) = a^2'), 12); // The counter hides the function: n · 2
	near(calc('floor = 3\ny = floor(2)'), 6);
	near(calc('y₁ + 1\ny1 = 5'), 6);
});

test('lists', () => {
	near(calc('m[mod(floor(x), 3)] + length(m)\nm = [5, 6, 7]', 4), 9);
	assert.ok(isNaN(calc('[1, 2][x]', 2)));
	assert.ok(isNaN(calc('[1, 2][x]', -1)));
	near(calc('m[1]\nm = [x, x^2]', 3), 9);
});

test('what is played', () => {
	const out = new Float64Array(16 * 3 + 1);
	const { evaluate, isStereo, outputs } = compile('y2 = 2x\ny1 = [x, −x]\nvol = 0.5\nvol2 = 0.5\nf0 = 100');
	evaluate(3, out);
	assert.deepEqual(outputs, ['y1', 'y2']);
	assert.equal(isStereo, true);
	assert.deepEqual([...out.slice(0, 7)], [3, -3, .5, 6, 6, .25, 100]);
	assert.deepEqual(compile('y1 = 5\ny = y1 + 1').outputs, ['y']);
});

test('line breaks, comments and separators', () => {
	near(calc('y = 1 +\n2\n\n+ 3 // comment = 5\n# another\n; a = 5'), 6);
	near(calc('a = 2; y = a · x', 4), 8);
	near(calc('y = max(1,\n\t2)'), 2);
});

test('errors', () => {
	fails('', /Write a formula/);
	fails('a = 5', /There is no y/);
	fails('y = sin(x', /"\(" is never closed/);
	fails('y = sin(x))', /Extra "\)"/);
	fails('y = (x]', /Expected "\)"/);
	fails('y = sin x', /needs brackets/);
	fails('y = V\nv = 1', /"V" is not defined\. Did you mean v\?/);
	fails('y = xa\na = 1', /Did you mean x · a\?/);
	fails('y = t', /Did you mean x\?/);
	fails('y = si(x)', /"si" is not defined\. Did you mean sin\?/);
	fails('y = x>>3', /Write shift\(a, −b\) instead of a >> b/);
	fails('y = x&3', /Write bitand/);
	fails('Y = x', /Write y instead of Y/);
	fails('y = Sin(x)', /Did you mean sin\?/);
	fails('y = X', /Did you mean x\?/);
	fails('y = PI', /Did you mean pi\?/);
	fails('y = cso(x)', /Did you mean cos\?/);
	fails('y = flor(x)', /Did you mean floor\?/);
	fails('y = peicewise(x < 0, 1, 2)', /Did you mean piecewise\?/);
	fails('y = foo(1, 2)', /"foo" is not defined$/);
	fails('y = slto\nslot = 1', /Did you mean slot\?/);
	fails('y = a\na = b\nb = a', /defined through itself: a → b → a/);
	fails('y = 1\ny = 2', /defined twice/);
	fails('y = mod(1)', /mod\(…\) needs 2 arguments/);
	fails('f(a, b) = a\ny = f(1)', /f\(a, b\) needs 2 arguments/);
	fails('y = [1, 2] + 1', /list can't be used here/);
	fails('y = [1, 2, 3]', /\[left, right\]/);
	fails('y = 1 @ 2', /Unexpected symbol "@"/);
	fails('y = 1 +', /Unexpected end|Unexpected/);
	fails('x = 5', /can't be redefined/);
	fails('y = 1\nbad = qwe', /"qwe" is not defined/);
	fails('1\n2', /has no name/);
});

test('names from JavaScript are not available', () => {
	for(const name of ['constructor', 'toString', '__proto__', 'globalThis', 'window', 'eval', 'step']) {
		fails(`y = ${ name }`, /not defined/);
		fails(`y = ${ name }(1)`, /not defined/);
	}
	near(calc('constructor = 5; y = constructor + return\nreturn = 1'), 6);
});

test('endless calculations are stopped', () => {
	assert.throws(() => calc('sum(n, 1, 1e12, n)'), /Too many steps/);
	assert.throws(() => calc('y = f(1)\nf(n) = f(n + 1)'));
	assert.throws(() => calc('y = f(40)\nf(n) = if(n < 2, 1, f(n - 1) + f(n - 2))'), /Too many steps/);
});
