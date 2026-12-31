// Songs library. To add a song, copy its parameters from the player controls:
//   author, name, date (YYYY-MM-DD), description, code - the formula;
//   mode - Pitch, Notes, Hertz, Waveform; wave - Sine, Triangle, Square, Saw, Organ;
//   xStart, xEnd - range of the graph; speed - units of x per second;
//   stereo - true if there are different left and right curves;
//   tags - chords, cover, drawing, effect, port, video;
//   drawMode, scale - how to show the graph: scale 0 is the whole graph, -1 is a half of it, etc;
//   url - link to the source; coverName, coverUrl - the original song.

const code = strings => strings.raw[0].trim();

const soundFactory = {
	author: 'Sound Factory',
	mode: 'Pitch',
	speed: 2,
	tags: ['video'],
	url: 'https://www.youtube.com/@Sound-Factory-x8t',
	wave: 'Sine',
	xEnd: 8,
	xStart: -8
};

const demo = { author: 'Mathbeat', date: '2026-12-31', mode: 'Pitch', speed: 2, wave: 'Sine', xEnd: 8, xStart: -8 };

export const songs = [{
	...soundFactory,
	name: 'Math functions you can hear 1/6',
	description: 'The graph flies up to infinity again and again, faster and faster.',
	code: code`
y = tan(x*abs(x)/4 - 4*sin(x/2))/2`
}, {
	...soundFactory,
	name: 'Math functions you can hear 2/6',
	description: 'The melody is written as digits of big numbers: 17 21 24 26 28… M(i) takes two digits at a time. ' +
		'Each note slides down to its pitch because of exp(−18 · t), and 0/0 makes the pauses.',
	code: code`
y = piecewise((M(k) > 0.5)*(late + (v < 0.88) + (abs(M(j + 1) - M(j)) < 0.5) > 0.5) > 0.5,
	M(k) - 3 + 2.5*(late + (abs(M(k) - M(k - 1)) > 0.5) > 0.5)*exp(-18*t), 0/0)/7.79
v = mod(2*x, 1)
M(i) = mod(floor(piecewise(i < 8, 1721242628282828, i < 16, 1620242628282828,
	i < 24, 1216192123210000, 1216192123210000)/10^(14 - 2*mod(i, 8))), 100)
j = floor(2*x) + 16
late = (j > 15.5)
b = mod(4*x, 16)
slot = piecewise(b < 6, floor(b/2), b < 8, floor(b) - 3, 5)
st = piecewise(b < 6, 2*floor(b/2), b < 8, floor(b), 8)
k = piecewise(late > 0.5, 8*floor(j/8) + slot, j)
t = piecewise(late > 0.5, (b - st)/2, v)`
}, {
	...demo,
	name: 'Hello, sine!',
	description: 'The simplest one: the higher the graph, the higher the sound.',
	code: code`
y = 2*sin(x)`
}, {
	...demo,
	name: 'Bouncing ball',
	description: 'Each jump is 1.25 times shorter than the previous one.',
	speed: 2.5,
	tags: ['effect', 'drawing'],
	xEnd: 14,
	xStart: 0,
	code: code`
y = 6*h^2*4*u*(1 - u) - 1
n = floor(log(1 - x/T, r)) // number of the jump
h = r^n
u = (x - T*(1 - h))/(3*h) // position inside the jump, from 0 to 1
T = 3/(1 - r) // the moment when the ball stops
r = 0.8`
}, {
	...demo,
	name: 'Never-ending rise',
	description: 'Shepard tone: six sounds rise together, the highest one fades out while the new lowest one fades ' +
		'in. It seems that the pitch goes up forever, but this is a loop of 6 seconds.',
	speed: 1,
	tags: ['chords', 'effect'],
	xEnd: 6,
	xStart: 0,
	code: code`
y1 = P(0)
y2 = P(1)
y3 = P(2)
y4 = P(3)
y5 = P(4)
y6 = P(5)
P(k) = octave*(mod(x/6 + k, 6) - 2.5)
V(k) = sin(pi*mod(x/6 + k, 6)/6)^2
octave = ln(2)/0.45
vol1 = V(0)
vol2 = V(1)
vol3 = V(2)
vol4 = V(3)
vol5 = V(4)
vol6 = V(5)`
}, {
	...demo,
	name: 'Hearts',
	description: 'Two curves make a heart: the upper half and the lower half are played together.',
	speed: 1,
	tags: ['chords', 'drawing'],
	wave: 'Triangle',
	xEnd: 9,
	xStart: -9,
	code: code`
y1 = 1.4*(abs(u)^(2/3) + sqrt(1 - u^2))
y2 = 1.4*(abs(u)^(2/3) - sqrt(1 - u^2))
u = mod(x, 3) - 1.5`
}, {
	...demo,
	name: 'Birds',
	description: 'Every bird sings its own random number of notes.',
	tags: ['effect'],
	code: code`
y = piecewise(v < 0.2 + 0.7*random(n), 4 + 2*random(n + 0.5) + sin(2*pi*k*v)*random(n + 0.7), 0/0)
n = floor(1.5*x) // number of the bird
v = mod(1.5*x, 1)
k = 3 + floor(9*random(n + 0.3))
vol = 0.4 + 0.6*random(n + 0.1)`
}, {
	...demo,
	name: 'Weierstrass function',
	description: 'It is continuous everywhere, but smooth nowhere. The more you zoom in, the more details there are.',
	speed: .5,
	tags: ['drawing'],
	wave: 'Triangle',
	xEnd: 2,
	xStart: -2,
	code: code`
y = sum(n, 0, 9, 0.6^n*cos(3^n*pi*x))`
}, {
	...demo,
	name: 'Laser battle',
	speed: 2,
	tags: ['effect'],
	wave: 'Saw',
	code: code`
y = 6 - 9*mod(v*s, 1)^0.4
v = mod(x, 1)
s = [2, 1, 4, 1, 3, 8, 2, 6][mod(floor(x), 8)] // shots in a series
vol = 1 - 0.8*mod(v*s, 1)`
}, {
	...demo,
	name: 'Damped spring',
	tags: ['drawing'],
	xEnd: 12,
	xStart: 0,
	code: code`
y = 5*exp(-x/3)*cos(pi*x*(1 + x/4))`
}, {
	...demo,
	name: 'Harmonic staircase',
	description: 'All frequencies are multiples of 110 Hz, so any of them fit together.',
	mode: 'Hertz',
	speed: 4,
	tags: ['chords'],
	wave: 'Organ',
	xEnd: 32,
	xStart: 0,
	code: code`
y1 = 110*(1 + mod(n, 8))
y2 = 110*(1 + mod(3*n, 7))
y3 = 55*(1 + mod(floor(n/4), 3))
n = floor(x)`
}, {
	...demo,
	name: 'Phone call',
	description: 'Each button of a phone is a sum of two sines. Here somebody dials the digits of π.',
	mode: 'Hertz',
	speed: 4,
	tags: ['chords', 'effect'],
	xEnd: 16,
	xStart: 0,
	code: code`
y1 = piecewise(v < 0.6, [941, 697, 697, 697, 770, 770, 770, 852, 852, 852][d], 0/0)
y2 = piecewise(v < 0.6, [1336, 1209, 1336, 1477, 1209, 1336, 1477, 1209, 1336, 1477][d], 0/0)
d = mod(floor(pi*10^floor(x)), 10)
v = mod(x, 1)
vol = (x < 13)`
}, {
	...demo,
	name: 'Passing car',
	description: 'Doppler effect: the pitch drops when the car passes by. The sound moves from left to right.',
	mode: 'Hertz',
	speed: 2,
	stereo: true,
	tags: ['effect'],
	wave: 'Saw',
	code: code`
y = [f, f*1.003]
f = (90 + 5*sin(40*x))/(1 + 0.25*x/sqrt(x^2 + 1))
vol = 1/(1 + x^2/3)`
}, {
	...demo,
	name: 'Digits of π',
	description: 'Each digit is a note of the C major scale.',
	mode: 'Notes',
	speed: 4,
	wave: 'Triangle',
	xEnd: 48,
	xStart: 0,
	code: code`
y = piecewise(mod(x, 1) < 0.9, 60 + 12*floor(d/7) + [0, 2, 4, 5, 7, 9, 11][mod(d, 7)], 0/0)
d = D[floor(x)]
D = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8, 9, 7, 9, 3, 2, 3, 8, 4, 6, 2, 6, 4,
	3, 3, 8, 3, 2, 7, 9, 5, 0, 2, 8, 8, 4, 1, 9, 7, 1, 6, 9, 3, 9, 9, 3, 7]
vol = 1 - 0.7*mod(x, 1)`
}, {
	...demo,
	name: 'Collatz conjecture',
	description: 'Take 27. If the number is odd, multiply it by 3 and add 1, otherwise divide it by 2. After 111 ' +
		'steps, having climbed up to 9232, it comes to 1.',
	mode: 'Notes',
	speed: 10,
	tags: ['drawing'],
	wave: 'Square',
	xEnd: 112,
	xStart: 0,
	code: code`
y = piecewise(mod(x, 1) < 0.8, 36 + round(4*log2(C(floor(x)))), 0/0)
C(n) = piecewise(n < 1, 27, next(C(n - 1)))
next(c) = piecewise(mod(c, 2) = 1, 3*c + 1, c/2)`
}, {
	...demo,
	name: 'Prime numbers',
	description: 'High notes are the prime numbers, and the low drum counts by four.',
	mode: 'Notes',
	speed: 8,
	tags: ['chords'],
	wave: 'Triangle',
	xEnd: 128,
	xStart: 0,
	code: code`
y1 = piecewise(prime = 1, 60 + [0, 3, 5, 7, 10, 12, 15][mod(n, 7)], 0/0)
prime = (n > 1)*(sum(d, 2, sqrt(n), mod(n, d) = 0) = 0)
n = floor(x)
vol1 = exp(-3*mod(x, 1))
y2 = 24 + 40*exp(-12*mod(x, 4))
vol2 = exp(-1.2*mod(x, 4))`
}, {
	...demo,
	name: 'Sierpiński arpeggio',
	description: 'Binary "and" of two counters draws the famous triangle.',
	mode: 'Notes',
	speed: 8,
	tags: ['drawing', 'chords'],
	wave: 'Square',
	xEnd: 128,
	xStart: 0,
	code: code`
y1 = piecewise(a > 0, 48 + 12*floor(a/5) + [0, 3, 5, 7, 10][mod(a, 5)], 0/0)
a = bitand(floor(x), floor(x/8))
y2 = 36 + [0, 0, -4, -2][mod(floor(x/16), 4)]
vol1 = 1 - 0.8*mod(x, 1)
vol2 = 0.7`
}, {
	...demo,
	name: 'Ode to Joy',
	coverName: 'Symphony No. 9 by Ludwig van Beethoven',
	mode: 'Notes',
	speed: 2.5,
	tags: ['chords', 'cover'],
	wave: 'Organ',
	xEnd: 32,
	xStart: 0,
	code: code`
// Melody: numbers of notes and their start times
y1 = piecewise(x < s[i + 1] - 0.1, m[i], 0/0)
i = sum(n, 1, 29, x >= s[n])
m = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62,
	64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 62, 60, 60]
s = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13.5, 14,
	16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29.5, 30, 32]
// Bass
y2 = piecewise(mod(x, 1) < 0.8, B[floor(x/4)] + 7*mod(floor(x), 2), 0/0)
B = [48, 43, 45, 43, 48, 43, 45, 48]
vol2 = 0.7`
}, {
	...demo,
	name: 'Für Elise',
	coverName: 'Bagatelle No. 25 by Ludwig van Beethoven',
	mode: 'Notes',
	speed: 5,
	tags: ['chords', 'cover'],
	wave: 'Triangle',
	xEnd: 48,
	xStart: 0,
	code: code`
y1 = N(R[n], R[n + 1])
y2 = N(L[n], L[n + 1])
N(a, b) = piecewise(a = 0, 0/0, (mod(x, 1) < 0.92) + (a = b), a, 0/0) // no pause if the next note is the same
n = floor(x)
R = [76, 75, 76, 75, 76, 71, 74, 72, 69, 69, 0, 60, 64, 69, 71, 71, 0, 64, 68, 71, 72, 72, 0, 64,
	76, 75, 76, 75, 76, 71, 74, 72, 69, 69, 0, 60, 64, 69, 71, 71, 0, 64, 72, 71, 69, 69, 0, 0]
L = [0, 0, 0, 0, 0, 0, 0, 0, 45, 52, 57, 0, 0, 0, 40, 52, 56, 0, 0, 0, 45, 52, 57, 0,
	0, 0, 0, 0, 0, 0, 0, 0, 45, 52, 57, 0, 0, 0, 40, 52, 56, 0, 0, 0, 45, 52, 57, 0]
vol = 1 - 0.4*mod(x, 1)`
}, {
	...demo,
	name: 'Korobeiniki',
	coverName: 'Russian folk song, 1861',
	description: 'It is also known as the music of the falling blocks.',
	mode: 'Notes',
	speed: 5.4,
	tags: ['chords', 'cover'],
	wave: 'Square',
	xEnd: 64,
	xStart: 0,
	code: code`
y1 = piecewise(x < s[i + 1] - 0.15, m[i], 0/0)
i = sum(n, 1, length(m) - 1, x >= s[n])
m = [76, 71, 72, 74, 72, 71, 69, 69, 72, 76, 74, 72, 71, 72, 74, 76, 72, 69, 69,
	74, 77, 81, 79, 77, 76, 72, 76, 74, 72, 71, 71, 72, 74, 76, 72, 69, 69]
s = [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15, 16, 19, 20, 22, 24, 26, 28,
	32, 35, 36, 38, 39, 40, 43, 44, 46, 47, 48, 50, 51, 52, 54, 56, 58, 60, 64]
y2 = piecewise(mod(x, 1) < 0.7, [40, 45, 40, 45, 38, 36, 40, 45][floor(x/8)] + 12*mod(floor(x), 2), 0/0)
vol1 = exp(-(x - s[i])/3)
vol2 = 0.8`
}, {
	...demo,
	name: 'In the Hall of the Mountain King',
	coverName: 'Peer Gynt by Edvard Grieg',
	description: 'The number of the note grows as 4^x, so the melody becomes four times faster.',
	mode: 'Notes',
	speed: 1,
	tags: ['cover'],
	wave: 'Triangle',
	xEnd: 26,
	xStart: 0,
	code: code`
y = piecewise((mod(p, 1) < 0.75) + (a = m[mod(n + 1, 32)]), a + 12*min(2, floor(n/32)), 0/0)
p = 128*(4^(x/26) - 1)/3
n = floor(p)
a = m[mod(n, 32)]
m = [47, 49, 50, 52, 54, 50, 54, 54, 53, 49, 53, 53, 52, 48, 52, 52,
	47, 49, 50, 52, 54, 50, 54, 59, 57, 54, 50, 54, 57, 57, 57, 57]`
}, {
	...demo,
	name: 'Canon chords',
	coverName: 'Canon in D by Johann Pachelbel',
	mode: 'Notes',
	speed: 4,
	tags: ['chords', 'cover'],
	wave: 'Organ',
	xEnd: 64,
	xStart: 0,
	code: code`
y1 = B[c] // bass
y2 = piecewise(mod(x, 1) < 0.85, B[c] + 12 + [0, T[c], 7, 12, 12 + T[c], 12, 7, T[c]][mod(floor(2*x), 8)], 0/0)
y3 = piecewise(x < 32, H[c], H[c] + [0, 5, 3, 5][mod(floor(x), 4)]*(mod(c, 2) = 0)) // melody
c = mod(floor(x/4), 8) // number of the chord
B = [50, 45, 47, 42, 43, 38, 43, 45]
T = [4, 4, 3, 3, 4, 4, 4, 4] // 4 for major chords, 3 for minor
H = [78, 76, 74, 73, 71, 69, 71, 73]
vol1 = 0.8
vol2 = 0.5*(1 - 0.6*mod(2*x, 1))
vol3 = 0.7*min(1, 8*mod(x, 4))`
}, {
	...demo,
	name: 'Four chords',
	description: 'A whole band in one formula: drums, bass, chords and melody. Here y is not the pitch, but the ' +
		'wave itself.',
	mode: 'Waveform',
	scale: -4,
	speed: 1,
	tags: ['chords'],
	xEnd: 16,
	xStart: 0,
	code: code`
y = 0.33*kick + 0.11*snare + 0.05*hat + 0.16*bass + 0.06*chords + 0.12*melody
b = 2*x // beats

// Drums
noise1 = 2*random(floor(24000*x)) - 1
kick = exp(-7*D(1))*sin(2*pi*(48*D(1) + 5*(1 - exp(-30*D(1)))))
snare = (mod(floor(b), 2) = 1)*exp(-14*D(1))*noise1
hat = exp(-40*D(0.5))*noise1
D(k) = mod(b, k)/2 // seconds since the last beat

// Bass, chords and melody
F(n) = 440*2^((n - 69)/12) // frequency of the note
c = mod(floor(b/4), 4)
r = [45, 41, 48, 43][c] // Am F C G
third = [3, 4, 4, 4][c]
bass = exp(-3*D(0.5))*sum(n, 1, 6, sin(2*pi*n*F(r - 12)*x)/n)
chords = sin(2*pi*F(r + 12)*x) + sin(2*pi*F(r + 12 + third)*x) + sin(2*pi*F(r + 19)*x)
melody = exp(-5*D(0.5))*sin(2*pi*F(a)*x + 2*exp(-9*D(0.5))*sin(4*pi*F(a)*x))
a = r + 24 + [0, 7, 12, 7, third + 12, 12, 7, 12, 0, 7, 14, 12, 7, third, 7, 12][mod(floor(2*b), 16)]`
}, {
	...demo,
	name: 'Concert pitch',
	description: 'A of 440 Hz. In the Waveform mode x is the time in seconds, and y is the position of the speaker.',
	mode: 'Waveform',
	scale: -7,
	speed: 1,
	xEnd: 2,
	xStart: 0,
	code: code`
y = 0.5*sin(2*pi*440*x)`
}, {
	...demo,
	name: 'Building a square wave',
	description: 'Fourier series: one more sine wave is added every second.',
	mode: 'Waveform',
	scale: -9,
	speed: 1,
	tags: ['drawing'],
	xEnd: 12,
	xStart: 0,
	code: code`
y = 0.6*sum(n, 0, floor(x), sin(2*pi*110*(2*n + 1)*x)/(2*n + 1))`
}, {
	...demo,
	name: 'Bells',
	description: 'FM synthesis: a sine inside of a sine.',
	mode: 'Waveform',
	scale: -3,
	speed: 1,
	stereo: true,
	tags: ['chords'],
	xEnd: 12,
	xStart: 0,
	code: code`
y = [0.4*bell(0) + 0.2*bell(1), 0.2*bell(0) + 0.4*bell(1)]
bell(k) = exp(-2*T(k))*sin(2*pi*F(k)*x + 6*exp(-3*T(k))*sin(2*pi*1.4*F(k)*x))
T(k) = mod(x + 0.75*k, 1.5) // seconds since the strike
F(k) = 220*2^([0, 3, 7, 10, 12, 15, 5, 8][mod(5*floor((x + 0.75*k)/1.5) + 3*k, 8)]/12)`
}, {
	...demo,
	name: 'Binaural beats',
	description: 'Listen with headphones: each ear hears a steady sound, and the beating appears only in your head.',
	mode: 'Waveform',
	scale: -8,
	speed: 1,
	stereo: true,
	xEnd: 8,
	xStart: 0,
	code: code`
y = [0.4*sin(2*pi*220*x), 0.4*sin(2*pi*224*x)]`
}, {
	...demo,
	name: 'The 42 melody',
	coverName: 'Bytebeat t*(42&t>>10)',
	description: 'One of the first bytebeats written as a math function.',
	mode: 'Waveform',
	scale: -4,
	speed: 1,
	tags: ['port'],
	xEnd: 16.384,
	xStart: 0,
	code: code`
y = mod(t*bitand(42, shift(t, -10)), 256)/128 - 1
t = floor(8000*x)
vol = 0.5`
}, {
	...demo,
	name: 'Sierpiński harmony',
	coverName: 'Bytebeat t&t>>8',
	mode: 'Waveform',
	scale: -4,
	speed: 1,
	tags: ['drawing', 'port'],
	xEnd: 8.192,
	xStart: 0,
	code: code`
y = mod(bitand(t, shift(t, -8)), 256)/128 - 1
t = floor(8000*x)
vol = 0.5`
}];
