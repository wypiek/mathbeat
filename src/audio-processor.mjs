import { compile, getErrorText } from './formula.mjs';
import { getFrequency, Synth } from './synth.mjs';

// The cache is divided into chunks, which are created only when they are needed
const CHUNK_SIZE = 8192;
// 2**25 values * 4 bytes = 134.2 MB. It is enough for 233 seconds of a single curve
const CACHE_LIMIT = 33554432;
// Stop calculating the formula after this number of errors
const ERRORS_LIMIT = 100;

class AudioProcessor extends AudioWorkletProcessor {
	constructor(...args) {
		super(...args);
		this.formula = null; // Compiled formula
		this.isPlaying = false;
		this.mode = 'Pitch';
		this.wave = 'Sine';
		this.playbackSpeed = 1; // Playback speed multiplier, negative for playing in reverse
		this.srDivisor = 1; // The formula is calculated once per this number of samples

		// --- Position on the graph ---
		this.speed = 2; // How many units of x are passed per second
		this.xStart = -8;
		this.xEnd = 8;
		this.sample = 0; // Position of the ball in audio samples, 0 is xStart
		this.totalSamples = 1; // Length of the graph in audio samples
		this.processedSamples = 0; // Counter of all played samples, for the lag detector
		this.quantumCounter = 0;

		// --- Sound ---
		this.synth = null;
		this.fade = 0; // Smoothed volume of the playback, removes clicks on pause
		this.fadeSmoothing = 1 - Math.exp(-1 / (sampleRate * .004));

		// --- Values of the current point ---
		this.point = null; // Buffer for the formula output
		this.frame = null; // [left, right, volume] for each curve: frequencies or raw values of the wave
		this.frameSample = -1; // The sample for which the frame was calculated

		// --- Errors ---
		this.errorsCount = 0;
		this.isErrorDisplayed = true; // Prevents sending of too many messages to the main thread

		// --- Cache ---
		this.isCachingEnabled = false;
		this.cacheChunks = new Map(); // Chunk index => { count, isFilled, values }
		this.cacheSize = 0; // Number of values in all chunks
		this.cacheSample = 0; // Position of calculations ahead of the ball while paused
		this.isCacheReady = false; // Everything is cached, or the limit is reached

		this.exportWavState = null;

		this.port.addEventListener('message', e => this.receiveData(e.data));
		this.port.start();
	}

	// Calculate the formula at the given sample. Result is written to the values array
	calculate(sample, values, offset) {
		const { formula, mode, point } = this;
		const { length } = this.frame;
		if(!formula || this.errorsCount >= ERRORS_LIMIT) {
			values.fill(0, offset, offset + length);
			return;
		}
		try {
			formula.evaluate(this.xStart + sample * this.speed / sampleRate, point);
		} catch(err) {
			values.fill(0, offset, offset + length);
			this.errorsCount++;
			this.sendError(err);
			return;
		}
		const base = point[length];
		for(let i = 0; i < length; i += 3) {
			const left = point[i];
			const right = point[i + 1];
			const volume = point[i + 2];
			if(mode === 'Waveform') {
				values[offset + i] = isFinite(left) ? left : 0;
				values[offset + i + 1] = isFinite(right) ? right : 0;
			} else {
				const frequency = values[offset + i] = getFrequency(mode, left, base);
				values[offset + i + 1] = left === right ? frequency : getFrequency(mode, right, base);
			}
			values[offset + i + 2] = volume > 0 ? Math.min(volume, 1) : 0;
		}
	}

	clearCache() {
		this.cacheChunks.clear();
		this.cacheSample = this.sample;
		this.cacheSize = 0;
		this.errorsCount = 0;
		this.frameSample = -1;
		this.isCacheReady = false;
	}

	// Get the part of the cache for the sample. Returns null if there is no more space
	getCacheChunk(idx) {
		let chunk = this.cacheChunks.get(idx);
		if(!chunk) {
			const size = CHUNK_SIZE * this.frame.length;
			if(this.cacheSize + size > CACHE_LIMIT) {
				return null;
			}
			this.cacheSize += size;
			chunk = { count: 0, isFilled: new Uint8Array(CHUNK_SIZE), values: new Float32Array(size) };
			this.cacheChunks.set(idx, chunk);
		}
		return chunk;
	}

	// Seconds of the continuous cache ahead of the ball
	getCacheSeconds() {
		const { totalSamples } = this;
		let count = 0;
		let sample = Math.floor(this.sample);
		while(count < totalSamples) {
			const idx = Math.floor(sample / CHUNK_SIZE);
			const chunk = this.cacheChunks.get(idx);
			if(!chunk) {
				break;
			}
			const chunkStart = idx * CHUNK_SIZE;
			const chunkEnd = Math.min(CHUNK_SIZE, totalSamples - chunkStart);
			let i = sample - chunkStart;
			const from = i;
			if(chunk.count >= chunkEnd) {
				i = chunkEnd;
			} else {
				while(i < chunkEnd && chunk.isFilled[i]) {
					i++;
				}
			}
			count += i - from;
			if(i < chunkEnd) {
				break;
			}
			sample = chunkStart + chunkEnd;
			if(sample >= totalSamples) {
				sample = 0; // The graph is played in a loop
			}
		}
		return Math.min(count, totalSamples) / sampleRate;
	}

	// Fill the frame with values at the given sample, taking them from the cache if possible
	loadFrame(sample) {
		if(this.frameSample === sample) {
			return;
		}
		this.frameSample = sample;
		const { frame } = this;
		const { length } = frame;
		const chunkIdx = Math.floor(sample / CHUNK_SIZE);
		const chunk = this.isCachingEnabled ? this.getCacheChunk(chunkIdx) : null;
		if(!chunk) {
			this.calculate(sample, frame, 0);
			return;
		}
		const idx = sample - chunkIdx * CHUNK_SIZE;
		const offset = idx * length;
		if(!chunk.isFilled[idx]) {
			this.calculate(sample, chunk.values, offset);
			chunk.isFilled[idx] = 1;
			chunk.count++;
		}
		for(let i = 0; i < length; ++i) {
			frame[i] = chunk.values[offset + i];
		}
	}

	// Calculate the formula ahead while the playback is paused, not longer than the given time
	precache(timeLimit) {
		if(!this.isCachingEnabled || this.isCacheReady || !this.formula) {
			return;
		}
		const { length } = this.frame;
		const endTime = Date.now() + timeLimit;
		let checked = 0;
		do {
			for(let i = 0; i < 128; ++i) {
				if(checked++ >= this.totalSamples) {
					this.isCacheReady = true;
					return;
				}
				const sample = this.cacheSample < this.totalSamples ? this.cacheSample : 0;
				this.cacheSample = sample + 1;
				const chunkIdx = Math.floor(sample / CHUNK_SIZE);
				const chunk = this.getCacheChunk(chunkIdx);
				if(!chunk) {
					this.isCacheReady = true;
					return;
				}
				const idx = sample - chunkIdx * CHUNK_SIZE;
				if(!chunk.isFilled[idx]) {
					this.calculate(sample, chunk.values, idx * length);
					chunk.isFilled[idx] = 1;
					chunk.count++;
				}
			}
		} while(Date.now() < endTime);
	}

	process(inputs, [chData]) {
		const len = chData[0].length;
		if(this.exportWavState) {
			this.processExportWavChunk(); // The output is silent
			return true;
		}
		if(!this.isPlaying) {
			this.precache(1);
		}
		const { srDivisor, synth, totalSamples } = this;
		if(synth && this.frame && (this.isPlaying || this.fade > 1e-4)) {
			const fadeTarget = this.isPlaying ? 1 : 0;
			for(let i = 0; i < len; ++i) {
				if(this.isPlaying) {
					this.loadFrame(Math.floor(this.sample / srDivisor) * srDivisor);
					this.sample += this.playbackSpeed;
					if(this.sample >= totalSamples || this.sample < 0) {
						this.sample = (this.sample % totalSamples + totalSamples) % totalSamples;
					}
				}
				const out = synth.render(this.frame, 0);
				this.fade += (fadeTarget - this.fade) * this.fadeSmoothing;
				chData[0][i] = out[0] * this.fade;
				chData[1][i] = out[1] * this.fade;
			}
			if(this.isPlaying) {
				this.processedSamples += len;
			}
		}
		if(++this.quantumCounter >= 8) {
			this.quantumCounter = 0;
			this.sendState();
		}
		return true;
	}

	receiveData(data) {
		const x = this.xStart + this.sample * this.speed / sampleRate;
		let isClearCache = false;
		let isUpdateSynth = false;

		if(typeof data.setFunction === 'string') {
			this.setFunction(data.setFunction);
			isClearCache = isUpdateSynth = true;
		}
		if(typeof data.mode === 'string') {
			this.mode = data.mode;
			isClearCache = isUpdateSynth = true;
		}
		if(typeof data.wave === 'string') {
			this.wave = data.wave;
			this.synth?.setWave(data.wave);
		}
		if(typeof data.speed === 'number') {
			this.speed = data.speed;
			isClearCache = true;
		}
		if(typeof data.xStart === 'number') {
			this.xStart = data.xStart;
			isClearCache = true;
		}
		if(typeof data.xEnd === 'number') {
			this.xEnd = data.xEnd;
			isClearCache = true;
		}
		if(typeof data.enableCaching === 'boolean') {
			this.isCachingEnabled = data.enableCaching;
			isClearCache ||= !data.enableCaching;
			this.isCacheReady = false;
		}
		if(typeof data.srDivisor === 'number') {
			this.srDivisor = data.srDivisor;
		}
		if(typeof data.playbackSpeed === 'number') {
			this.playbackSpeed = data.playbackSpeed;
		}
		if(typeof data.isPlaying === 'boolean') {
			this.isPlaying = data.isPlaying;
			this.cacheSample = Math.floor(this.sample);
		}
		if(data.errorDisplayed === true) {
			this.isErrorDisplayed = true;
		}

		if(isUpdateSynth && this.formula) {
			this.updateSynth();
		}
		if(isClearCache) {
			this.totalSamples = Math.max(1, Math.round((this.xEnd - this.xStart) / this.speed * sampleRate));
			this.setX(x);
			this.clearCache();
		}
		if(typeof data.x === 'number') {
			this.setX(data.x);
		}
		if(data.resetTime === true) {
			// If playing in reverse, start from the end
			this.sample = this.playbackSpeed < 0 && data.isPlaying !== false ? this.totalSamples - 1 : 0;
			this.sendState();
		}
		if(data.runPrecache === true) {
			this.precache(5);
			this.sendState();
		}
		if(typeof data.exportWav === 'object') {
			this.startExportWav(data.exportWav);
		}
		if(data.cancelExportWav === true) {
			this.exportWavState = null;
		}
	}

	sendError(err) {
		if(this.isErrorDisplayed) {
			this.isErrorDisplayed = false;
			this.port.postMessage({ error: { message: getErrorText(err, this.formula?.code || '') } });
		}
	}

	// Send the current position to the main thread
	sendState() {
		const data = {
			isCacheReady: this.isCacheReady,
			processedSamples: this.processedSamples,
			sample: this.sample
		};
		if(this.isCachingEnabled) {
			data.cacheSeconds = this.getCacheSeconds();
		}
		this.port.postMessage(data);
	}

	// The code was already checked in the main thread
	setFunction(code) {
		try {
			this.formula = compile(code);
			this.formula.code = code;
		} catch(err) {
			this.sendError(err);
			return;
		}
		this.point = new Float64Array(this.formula.size);
	}

	setX(x) {
		const sample = Math.round((x - this.xStart) / this.speed * sampleRate);
		this.sample = sample >= 0 && sample < this.totalSamples ? sample : 0;
		this.cacheSample = this.sample;
		this.frameSample = -1;
	}

	updateSynth() {
		const { isStereo, outputs, size } = this.formula;
		this.frame = new Float32Array(size - 1);
		const { synth } = this;
		// Keep the sounding synth if possible, so that the song continues smoothly while editing
		if(!synth || synth.curvesCount !== outputs.length || synth.isStereo !== isStereo ||
			synth.isRaw !== (this.mode === 'Waveform')
		) {
			this.synth = new Synth(sampleRate, outputs.length, isStereo, this.mode, this.wave);
		}
	}

	// ---[ EXPORT TO WAV FILE ]---

	startExportWav({ durationSeconds, isNormalize = true, sampleRate: targetRate = sampleRate, x }) {
		if(!this.formula) {
			return;
		}
		const totalSamples = Math.max(1, Math.floor(targetRate * durationSeconds));
		const { isStereo, outputs } = this.formula;
		this.exportWavState = {
			currentIdx: 0,
			isNormalize,
			maxPeak: 0,
			rawL: new Float32Array(totalSamples),
			rawR: new Float32Array(totalSamples),
			startSample: Math.max(0, Math.round((x - this.xStart) / this.speed * sampleRate)),
			stepRatio: sampleRate / targetRate,
			synth: new Synth(targetRate, outputs.length, isStereo, this.mode, this.wave),
			targetRate,
			totalSamples
		};
	}

	// Process the next chunk of audio for WAV export
	processExportWavChunk() {
		const st = this.exportWavState;
		const { rawL, rawR } = st;
		const chunkEnd = Math.min(st.totalSamples, st.currentIdx + 16384);
		for(let i = st.currentIdx; i < chunkEnd; ++i) {
			const sample = Math.floor(st.startSample + i * st.stepRatio) % this.totalSamples;
			this.loadFrame(Math.floor(sample / this.srDivisor) * this.srDivisor);
			const [left, right] = st.synth.render(this.frame, 0);
			rawL[i] = left;
			rawR[i] = right;
			st.maxPeak = Math.max(st.maxPeak, Math.abs(left), Math.abs(right));
		}
		st.currentIdx = chunkEnd;
		this.port.postMessage({
			exportWavProgress: {
				percent: Math.floor(chunkEnd / st.totalSamples * 100),
				status: chunkEnd < st.totalSamples ? 'Rendering audio...' : 'Encoding WAV...'
			}
		});
		if(chunkEnd >= st.totalSamples) {
			this.finalizeWavExport();
		}
	}

	// Create the WAV file and send it to the main thread
	finalizeWavExport() {
		const { isNormalize, maxPeak, rawL, rawR, targetRate, totalSamples } = this.exportWavState;
		this.exportWavState = null;

		// 44 bytes for the WAV header + data (samples * 2 channels * 2 bytes)
		const numChannels = 2;
		const bitDepth = 16;
		const dataByteLength = totalSamples * numChannels * 2;
		const wavBuffer = new ArrayBuffer(44 + dataByteLength);
		const view = new DataView(wavBuffer);
		const writeString = (offset, str) => {
			for(let i = 0; i < str.length; ++i) {
				view.setUint8(offset + i, str.charCodeAt(i));
			}
		};

		// Form the standard RIFF/WAVE header
		writeString(0, 'RIFF');
		view.setUint32(4, 36 + dataByteLength, true);
		writeString(8, 'WAVE');
		writeString(12, 'fmt ');
		view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
		view.setUint16(20, 1, true); // AudioFormat (1 = PCM without compression)
		view.setUint16(22, numChannels, true);
		view.setUint32(24, targetRate, true);
		view.setUint32(28, targetRate * numChannels * (bitDepth / 8), true); // ByteRate
		view.setUint16(32, numChannels * (bitDepth / 8), true); // BlockAlign
		view.setUint16(34, bitDepth, true);
		writeString(36, 'data');
		view.setUint32(40, dataByteLength, true);

		const gain = isNormalize && maxPeak > .0001 ? 1 / maxPeak : 1;
		let offset = 44;
		for(let i = 0; i < totalSamples; ++i) {
			for(const raw of [rawL, rawR]) {
				const value = Math.max(-1, Math.min(1, raw[i] * gain));
				view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7FFF, true);
				offset += 2;
			}
		}
		this.port.postMessage({ exportWavResult: { targetRate, wavBuffer } }, [wavBuffer]);
	}
}

registerProcessor('audioProcessor', AudioProcessor);
