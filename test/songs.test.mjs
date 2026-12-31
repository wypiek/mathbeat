import assert from 'node:assert/strict';
import test from 'node:test';
import { compile } from '../src/formula.mjs';
import { songs } from '../src/songs.mjs';
import { getFrequency, modes, Synth, waves } from '../src/synth.mjs';

// Play one loop of the song, calculating the formula 6000 times per second
function render({ code, mode, speed, wave, xEnd, xStart }) {
	const rate = 48000;
	const { evaluate, isStereo, outputs, size } = compile(code);
	const synth = new Synth(rate, outputs.length, isStereo, mode, wave);
	const point = new Float64Array(size);
	const frame = new Float32Array(size - 1);
	const total = Math.round((xEnd - xStart) / speed * rate);
	let heard = 0;
	let peak = 0;
	for(let i = 0; i < total; ++i) {
		if(i % 8 === 0) {
			evaluate(xStart + i * speed / rate, point);
			for(let j = 0; j < frame.length; ++j) {
				frame[j] = j % 3 === 2 ? Math.max(0, Math.min(1, point[j] || 0)) :
					mode === 'Waveform' ? point[j] : getFrequency(mode, point[j], point[size - 1]);
			}
		}
		const [left, right] = synth.render(frame, 0);
		assert.ok(Number.isFinite(left) && Number.isFinite(right), `wrong value at x=${ xStart + i * speed / rate }`);
		const value = Math.max(Math.abs(left), Math.abs(right));
		peak = Math.max(peak, value);
		heard += value > .01 ? 1 : 0;
	}
	return { heard: heard / total, peak };
}

for(const song of songs) {
	test(`song: ${ song.name }`, () => {
		for(const key of ['author', 'name', 'code', 'mode', 'speed', 'wave', 'xStart', 'xEnd']) {
			assert.ok(song[key] !== undefined, `${ key } is missing`);
		}
		assert.ok(modes.includes(song.mode) && waves.includes(song.wave));
		assert.equal(!!song.stereo, compile(song.code).isStereo);
		assert.equal(!!song.tags?.includes('chords') && song.mode !== 'Waveform',
			compile(song.code).outputs.length > 1);
		const { heard, peak } = render(song);
		console.log(`${ song.name }: heard ${ (heard * 100).toFixed(0) }%, peak ${ peak.toFixed(2) }`);
		assert.ok(heard > .3, `only ${ heard * 100 }% of the song is heard`);
		assert.ok(peak > .1);
	});
}
