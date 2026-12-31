// Turns the graph into sound: converts y to a frequency and generates the wave

export const modes = ['Pitch', 'Notes', 'Hertz', 'Waveform'];
export const waves = ['Sine', 'Triangle', 'Square', 'Saw', 'Organ'];

// The pitch scale of the "Math functions you can hear" videos: f = f0 · e^(0.45 · y).
// One octave is y = ln(2)/0.45 = 1.54, one semitone is y = 1/7.79
export const BASE_FREQUENCY = 220;
export const PITCH_FACTOR = .45;

// Sounds outside of the hearing range are silent
const MIN_FREQUENCY = 16;
const MAX_FREQUENCY = 20000;

// Get the frequency (Hz) for the point of the graph. Zero means silence
export function getFrequency(mode, y, base) {
	let freq;
	switch(mode) {
	case 'Notes': // MIDI note numbers: 60 is the middle C, 69 is A 440 Hz
		freq = 440 * 2 ** ((y - 69) / 12);
		break;
	case 'Hertz':
		freq = Math.abs(y);
		break;
	default: freq = (base > 0 ? base : BASE_FREQUENCY) * Math.exp(PITCH_FACTOR * y);
	}
	return freq >= MIN_FREQUENCY && freq <= MAX_FREQUENCY ? freq : 0;
}

// Smooth the steps of square and saw waves, to avoid false tones at high frequencies (PolyBLEP)
function smoothStep(phase, delta) {
	if(phase < delta) {
		phase /= delta;
		return phase + phase - phase * phase - 1;
	}
	if(phase > 1 - delta) {
		phase = (phase - 1) / delta;
		return phase * phase + phase + phase + 1;
	}
	return 0;
}

const TAU = 2 * Math.PI;

// phase: from 0 to 1, delta: the phase step per sample
const waveFunctions = {
	Sine: phase => Math.sin(TAU * phase),
	Triangle: phase => 1.1 * (phase < .25 ? 4 * phase : phase < .75 ? 2 - 4 * phase : 4 * phase - 4),
	Square: (phase, delta) => .5 * ((phase < .5 ? 1 : -1) + smoothStep(phase, delta) -
		smoothStep((phase + .5) % 1, delta)),
	Saw: (phase, delta) => .6 * (2 * phase - 1 - smoothStep(phase, delta)),
	// Drawbars: harmonics 1, 2, 3, 4, 6, 8. Those above the half of the sample rate are skipped
	Organ(phase, delta) {
		const angle = TAU * phase;
		let sum = Math.sin(angle);
		if(delta < .25) {
			sum += .5 * Math.sin(2 * angle);
		}
		if(delta < .166) {
			sum += .3 * Math.sin(3 * angle);
		}
		if(delta < .125) {
			sum += .25 * Math.sin(4 * angle);
		}
		if(delta < .083) {
			sum += .1 * Math.sin(6 * angle);
		}
		if(delta < .0625) {
			sum += .1 * Math.sin(8 * angle);
		}
		return .55 * sum;
	}
};

export class Synth {
	/**
	 * @param {number} sampleRate
	 * @param {number} curvesCount - number of curves played together
	 * @param {boolean} isStereo - left and right channels are different
	 * @param {string} mode
	 * @param {string} wave
	 */
	constructor(sampleRate, curvesCount, isStereo, mode, wave) {
		this.curvesCount = curvesCount;
		this.frequencies = new Float64Array(curvesCount * 2);
		this.gains = new Float64Array(curvesCount * 2); // Loudness compensation for the current frequencies
		this.isRaw = mode === 'Waveform';
		this.isStereo = isStereo;
		this.levels = new Float64Array(curvesCount * 2); // Smoothed volume, removes clicks around pauses
		this.mix = this.isRaw ? 1 / curvesCount : .5 / Math.sqrt(curvesCount);
		this.phases = new Float64Array(curvesCount * 2);
		this.sampleRate = sampleRate;
		this.smoothing = 1 - Math.exp(-1 / (sampleRate * .002));
		this.out = [0, 0];
		this.setWave(wave);
	}

	oscillator(i, frequency, volume) {
		if(!frequency) {
			volume = 0; // Keep the previous frequency while fading out
		} else if(frequency !== this.frequencies[i]) {
			this.frequencies[i] = frequency;
			// High tones are heard louder than low ones
			this.gains[i] = Math.min(1.3, Math.max(.3, (440 / frequency) ** .3));
		}
		const level = this.levels[i] += (volume - this.levels[i]) * this.smoothing;
		const delta = this.frequencies[i] / this.sampleRate;
		let phase = this.phases[i] + delta;
		phase -= Math.floor(phase);
		this.phases[i] = phase;
		return level < 1e-5 ? 0 : level * this.gains[i] * this.waveFunction(phase, delta);
	}

	// Calculate the next sample from the frame: [left, right, volume] for each curve
	render(frame, offset) {
		let left = 0;
		let right = 0;
		for(let i = 0; i < this.curvesCount; ++i) {
			const idx = offset + i * 3;
			const volume = frame[idx + 2];
			if(this.isRaw) {
				left += frame[idx] * volume;
				right += frame[idx + 1] * volume;
				continue;
			}
			const value = this.oscillator(i * 2, frame[idx], volume);
			left += value;
			right += this.isStereo ? this.oscillator(i * 2 + 1, frame[idx + 1], volume) : value;
		}
		this.out[0] = Math.max(-1, Math.min(1, left * this.mix));
		this.out[1] = Math.max(-1, Math.min(1, right * this.mix));
		return this.out;
	}

	setWave(wave) {
		this.waveFunction = waveFunctions[wave] || waveFunctions.Sine;
	}
}
