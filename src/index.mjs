import { Editor } from './editor.mjs';
import { getErrorText } from './formula.mjs';
import { Library } from './library.mjs';
import { Scope } from './scope.mjs';
import { modes, waves } from './synth.mjs';
import { UI } from './ui.mjs';
import { getSongFromUrl, getUrlFromSong } from './url.mjs';
import { formatNumber, parseNumber } from './utils.mjs';

const AUDIO_RATE = 48000;
const DEFAULT_SONG = { mode: 'Pitch', speed: 2, wave: 'Sine', xEnd: 8, xStart: -8 };

const editor = new Editor();
const library = new Library();
const scope = new Scope();
const ui = new UI();

globalThis.mathbeat = new class {
	constructor() {
		// Settings
		this.defaultSettings = {
			autoplay: true,
			caching: true,
			codeStyle: 'Atom Dark',
			colorDiagram: '#0080ff',
			colorStereo: 1,
			colorTimeCursor: '#80bbff',
			colorWaveform: '#ffffff',
			drawMode: scope.drawMode,
			drawScale: scope.drawScale,
			fftSize: scope.fftSize,
			isSeconds: false,
			libraryFilters: library.filters,
			mathSigns: true,
			preview: scope.isPreview,
			showAllSongs: library.showAllSongs,
			srDivisor: 1,
			themeStyle: 'Default Dark',
			volume: .5
		};
		this.settings = { ...this.defaultSettings };

		// Playback and calculations
		this.isPlaying = false;
		this.playbackSpeed = 1;
		this.playStartSample = null; // Position where the playback was started, until the sound is heard
		this.sample = 0; // Position on the graph in audio samples, received from the worker
		this.sampleTime = 0; // The time when it was received

		// Parameters of the current song
		this.mode = DEFAULT_SONG.mode;
		this.speed = DEFAULT_SONG.speed; // How many units of x are passed per second
		this.wave = DEFAULT_SONG.wave;
		this.xEnd = DEFAULT_SONG.xEnd;
		this.xStart = DEFAULT_SONG.xStart;

		// Lag detection
		this.isLagging = false;
		this.lastProcessedSamples = undefined; // The last number of played samples received from the worker
		this.lastUpdateTime = 0; // The last time it was updated
		this.updateCounter = 0;

		// Audio nodes
		this.audioCtx = null;
		this.audioGain = null;
		this.audioWorkletNode = null;

		// The worker doesn't run until the first user interaction.
		// Before this, a timer sends signals to it to warm up the cache
		this.isCacheReady = false;
		this.precacheInterval = null;

		this.urlTimer = null;

		// Start the initialization
		this.init();
	}

	// Length of the graph in audio samples
	get totalSamples() {
		return Math.max(1, Math.round((this.xEnd - this.xStart) / this.speed * AUDIO_RATE));
	}

	// Detect the calculation lag, taking a measurement once every 60 messages from the worker
	detectLag(processedSamples) {
		this.updateCounter++;
		if(this.updateCounter < 60) {
			return;
		}
		this.updateCounter = 0;
		const currentTime = performance.now();
		if(this.lastUpdateTime && this.lastProcessedSamples !== undefined) {
			// How many samples should have been played during this time, and how many were actually played
			const idealSamples = (currentTime - this.lastUpdateTime) * AUDIO_RATE / 1000;
			const realSamples = processedSamples - this.lastProcessedSamples;
			const lag = Math.max(0, Math.min(999, Math.round((idealSamples - realSamples) / idealSamples * 100)));
			ui.controlLag.textContent = lag + '%';

			// Switching the red color indicator
			this.isLagging = lag > 3;
			ui.controlLag.classList.toggle('control-lag-red', this.isLagging);
		}

		// Remember the current markers for the next measurement
		this.lastUpdateTime = currentTime;
		this.lastProcessedSamples = processedSamples;
	}

	// Get the value of x, which is heard right now
	getCurrentX() {
		let { sample } = this;
		if(this.isPlaying && this.audioCtx.state === 'running') {
			// The worker sends its position not so often, so calculate how far the ball has moved since then.
			// The sound comes out of the speakers later than it is calculated
			const latency = this.audioCtx.outputLatency || this.audioCtx.baseLatency || 0;
			const passedTime = Math.min(.25, (performance.now() - this.sampleTime) / 1000) - latency;
			sample += passedTime * AUDIO_RATE * this.playbackSpeed;
			// After pressing "play" wait for the sound instead of moving backward
			if(this.playStartSample !== null) {
				if((sample - this.playStartSample) * this.playbackSpeed < 0) {
					sample = this.playStartSample;
				} else {
					this.playStartSample = null;
				}
			}
			const { totalSamples } = this;
			sample = (sample % totalSamples + totalSamples) % totalSamples;
		}
		return this.getX(sample);
	}

	// Get the text for the counter based on the current units
	getTime(x) {
		return this.settings.isSeconds ? ((x - this.xStart) / this.speed).toFixed(2) :
			x.toFixed(this.xEnd - this.xStart < 2 ? 4 : 2);
	}

	getX(sample) {
		return this.xStart + sample * this.speed / AUDIO_RATE;
	}

	// Main events handler on the page
	handleEvent(event) {
		let elem = event.target;
		const { classList } = elem;
		switch(event.type) {

		// Handle change events
		case 'change':
			switch(elem.id) {
			case 'control-code-style':
				this.setCodeStyle(elem.value);
				this.saveSettings();
				break;
			case 'control-color-diagram':
				this.setColorDiagram(elem.value);
				this.saveSettings();
				break;
			case 'control-color-stereo':
				this.setColorStereo(+elem.value);
				ui.controlColorDiagramInfo.innerHTML = scope.getColorTest('colorDiagram');
				ui.controlColorWaveformInfo.innerHTML = scope.getColorTest('colorWaveform');
				this.saveSettings();
				break;
			case 'control-color-timecursor':
				this.setColorTimeCursor(elem.value);
				this.saveSettings();
				break;
			case 'control-color-waveform':
				this.setColorWaveform(elem.value);
				this.saveSettings();
				break;
			case 'control-drawmode':
				this.setDrawMode(elem.value);
				this.saveSettings();
				break;
			case 'control-mode':
				this.setMode(elem.value);
				break;
			case 'control-preview':
				this.togglePreview(elem.checked);
				this.saveSettings();
				break;
			case 'control-signs':
				this.toggleSigns(elem.checked);
				this.saveSettings();
				library.showSongs();
				break;
			case 'control-speed':
			case 'control-speed-select':
				this.setSpeed(parseNumber(elem.value));
				break;
			case 'control-theme-style':
				this.setThemeStyle(elem.value, false);
				this.saveSettings();
				break;
			case 'control-wave':
				this.setWave(elem.value);
				break;
			case 'control-x-end':
				this.setRange(this.xStart, parseNumber(elem.value));
				break;
			case 'control-x-start':
				this.setRange(parseNumber(elem.value), this.xEnd);
				break;
			case 'library-expand-checkbox':
				library.showAllSongs = elem.checked;
				ui.toggleExpandSongs(library.showAllSongs);
				this.saveSettings();
				break;
			}
			return;

		// Handle click events
		case 'click':
			// Clicks on elements with specific tags
			switch(elem.tagName) {
			case 'svg':
				elem = elem.parentNode;
				break;
			case 'use':
				elem = elem.parentNode.parentNode;
				break;
			default:
				if(classList.contains('control-fast-multiplier')) {
					elem = elem.parentNode;
				}
				/* Fall through */
			}

			// Click on elements with specific ids
			switch(elem.id) {
			case 'canvas-container':
			case 'canvas-main':
			case 'canvas-play':
			case 'canvas-timecursor':
				this.playbackToggle(!this.isPlaying);
				break;
			case 'control-autoplay':
				this.toggleAutoplay(!this.settings.autoplay);
				this.saveSettings();
				break;
			case 'control-cache-toggle':
				this.toggleCaching(!this.settings.caching);
				this.saveSettings();
				break;
			case 'control-counter':
			case 'control-pause':
				this.playbackToggle(false);
				break;
			case 'control-counter-units':
				this.settings.isSeconds = !this.settings.isSeconds;
				this.setCounterUnits();
				this.saveSettings();
				break;
			case 'control-expand':
				ui.expandEditor();
				break;
			case 'control-export':
				// Stop playback before opening the export to WAV window
				this.playbackToggle(false);
				this.openExportWavWindow();
				break;
			case 'control-link':
				this.saveUrl();
				ui.copyLink();
				break;
			case 'control-play-backward':
				this.playbackToggle(true, true, -1);
				break;
			case 'control-play-forward':
				this.playbackToggle(true, true, 1);
				break;
			case 'control-reset':
				this.resetTime();
				break;
			case 'control-scale':
				this.resetScopeAdjustment();
				this.saveSettings();
				break;
			case 'control-scale-down':
				this.setScopeAdjustment(-1, elem);
				this.saveSettings();
				break;
			case 'control-scale-up':
				this.setScopeAdjustment(1, elem);
				this.saveSettings();
				break;
			case 'control-srdivisor-down':
				this.setSRDivisor(-1);
				this.saveSettings();
				break;
			case 'control-srdivisor-up':
				this.setSRDivisor(1);
				this.saveSettings();
				break;
			case 'control-stop':
				this.playbackStop();
				break;
			case 'export-wav-cancel':
			case 'export-wav-close':
				// Cancel the WAV export (if in progress) and close the export window
				this.sendData({ cancelExportWav: true });
				ui.exportWavWindow.close();
				break;
			case 'export-wav-time-current':
				ui.exportWavStart.value = this.getTime(this.getX(this.sample));
				break;
			case 'export-wav-time-start':
				ui.exportWavStart.value = this.getTime(this.xStart);
				break;
			case 'scroll-btn-down':
				ui.containerScroll.scrollTo({ top: ui.containerScroll.scrollHeight, behavior: 'smooth' });
				break;
			case 'scroll-btn-up':
				ui.containerScroll.scrollTo({ top: 0, behavior: 'smooth' });
				break;

			// Click on elements with specific classes
			default:
				switch(true) {
				case classList.contains('article-button'):
					ui.onclickArticleNavButton(elem);
					break;
				case classList.contains('code-load'):
				case classList.contains('code-text'):
					this.onclickSong(elem);
					break;
				case classList.contains('code-size'):
					this.onclickSong(elem.parentNode);
					break;
				case classList.contains('export-wav-duration-preset'):
					// Set the WAV export duration in seconds, or in loops of the graph
					ui.exportWavDuration.value = elem.dataset.dur ||
						+(elem.dataset.loops * this.totalSamples / AUDIO_RATE).toFixed(3);
					break;
				case classList.contains('export-wav-samplerate-preset'):
					// Set the WAV export sample rate based on the selected preset
					ui.exportWavSampleRate.value = elem.dataset.rate;
					break;
				case classList.contains('filter-button'):
					// Apply the selected library filter
					ui.onclickFilterButton(elem);
					this.updateLibraryFilters();
					this.saveSettings();
					library.showSongs();
					break;
				}
			}
			return;

		// Handle input events on elements with specific ids
		case 'input':
			switch(elem.id) {
			case 'control-volume':
				// Update the volume based on the current input value
				this.setVolume();
				this.saveSettings();
				break;
			case 'library-search-input':
				// Apply the search filter
				this.updateLibraryFilters();
				this.saveSettings();
				library.showSongs();
				break;
			}
			return;

		// Apply the values from the text fields when Enter is pressed
		case 'keydown':
			if(event.key === 'Enter') {
				if(elem.id === 'control-counter') {
					this.oninputTimeCounter();
				} else if(elem.id === 'control-x-start' || elem.id === 'control-x-end') {
					elem.blur();
				}
			}
			return;

		// Update element titles on mouseover
		case 'mouseover':
			if(classList.contains('code-load') || classList.contains('code-text')) {
				elem.title = 'Click to play this formula';
			} else if(classList.contains('songs-header')) {
				elem.title = 'Click to show/hide the songs';
			}
			return;

		// Handle scrolling within the scrollable container
		case 'scroll':
			ui.onscrollContainer();
			return;

		// Handle the export to WAV form submission
		case 'submit':
			event.preventDefault();
			this.onsubmitExportWav();
			return;
		}
	}

	// Initial running on the page
	async init() {
		try {
			Object.assign(this.settings, JSON.parse(localStorage.mathbeatSettings || '{}'));
			scope.drawMode = this.settings.drawMode;
			scope.drawScale = this.settings.drawScale;
			scope.isPreview = this.settings.preview;
			scope.setFFTSize(+this.settings.fftSize || 10);
			library.filters = this.settings.libraryFilters;
			library.showAllSongs = this.settings.showAllSongs;
		} catch(err) {
			console.error(`Couldn't load the settings: ${ err }`);
		}
		this.setThemeStyle(this.settings.themeStyle, true);
		await this.initAudio();
		if(document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', () => this.initAfterDom());
			return;
		}
		this.initAfterDom();
	}

	// Running after the DOM content was loaded
	initAfterDom() {
		editor.init(); // Initialize the code editor and CodeMirror
		ui.initElements(); // Initialize UI elements and controls
		scope.initElements(); // Initialize canvas elements and window resize handling

		// Apply initial settings to the UI and scope
		this.setVolume(parseFloat(this.settings.volume));
		this.setCounterUnits();
		this.setCodeStyle(this.settings.codeStyle);
		this.setColorStereo(this.settings.colorStereo);
		this.setColorDiagram(this.settings.colorDiagram);
		this.setColorWaveform(this.settings.colorWaveform);
		this.setColorTimeCursor(this.settings.colorTimeCursor);
		this.setScopeAdjustment(0);
		this.toggleCaching(this.settings.caching);
		this.toggleAutoplay(this.settings.autoplay);
		this.togglePreview(this.settings.preview);
		this.toggleSigns(this.settings.mathSigns);

		// Load the song from the location hash
		this.loadCode(getSongFromUrl(window.location.hash) || { code: editor.value }, false);
		window.addEventListener('hashchange', () => {
			const song = getSongFromUrl(window.location.hash);
			if(song) {
				this.loadCode(song, false);
			}
		});
		this.saveSettings();

		// Apply library filters and update UI controls
		ui.setLibraryFilters(library.filters);
		ui.controlDrawMode.value = scope.drawMode;
		ui.controlThemeStyle.value = this.settings.themeStyle;
		ui.controlCodeStyle.value = this.settings.codeStyle;
		library.showSongs();

		// Add event listeners for UI elements
		ui.mainElem.addEventListener('click', this);
		ui.mainElem.addEventListener('change', this);
		ui.containerFixed.addEventListener('input', this);
		ui.containerFixed.addEventListener('keydown', this);
		ui.containerScroll.addEventListener('input', this);
		ui.containerScroll.addEventListener('mouseover', this);
		ui.containerScroll.addEventListener('scroll', this);
		ui.exportWavWindow.addEventListener('click', this);
		ui.exportWavWindow.addEventListener('submit', this);
	}

	// Audio context initialization
	async initAudio() {
		// Allow the sound on iPhones in the silent mode
		if(navigator.audioSession) {
			navigator.audioSession.type = 'playback';
		}
		this.audioCtx = new AudioContext({ latencyHint: 'balanced', sampleRate: AUDIO_RATE });
		this.audioGain = new GainNode(this.audioCtx);
		this.audioGain.connect(this.audioCtx.destination);

		// Analyser for FFT mode
		scope.analyser = [this.audioCtx.createAnalyser(), this.audioCtx.createAnalyser()];
		scope.analyser[0].minDecibels = scope.analyser[1].minDecibels = scope.minDecibels;
		scope.analyser[0].maxDecibels = scope.analyser[1].maxDecibels = scope.maxDecibels;
		scope.setFFTAnalyzer();

		// Connect the analyzer to the audio context
		const splitter = this.audioCtx.createChannelSplitter(2);
		splitter.connect(scope.analyser[0], 0);
		splitter.connect(scope.analyser[1], 1);

		const analyserGain = new GainNode(this.audioCtx);
		analyserGain.connect(splitter);

		// AudioWorklet for main calculations processing
		await this.audioCtx.audioWorklet.addModule('./build/audio-processor.mjs');
		this.audioWorkletNode = new AudioWorkletNode(this.audioCtx, 'audioProcessor',
			{ outputChannelCount: [2] });
		this.audioWorkletNode.port.addEventListener('message', event => this.receiveData(event.data));
		this.audioWorkletNode.port.start();
		this.audioWorkletNode.connect(this.audioGain);
		this.audioWorkletNode.connect(analyserGain);
	}

	// Apply the song to the player controls, scope and audio worker
	loadCode(song, isFromLibrary = true) {
		const { code, drawMode, mode, scale, speed, wave, xEnd, xStart } = { ...DEFAULT_SONG, ...song };
		this.playbackToggle(false);
		this.mode = ui.controlPlaybackMode.value = scope.mode = modes.includes(mode) ? mode : DEFAULT_SONG.mode;
		this.wave = ui.controlWave.value = waves.includes(wave) ? wave : DEFAULT_SONG.wave;
		ui.controlWave.disabled = this.mode === 'Waveform';
		this.setSpeed(+speed, false);
		this.setRange(+xStart, +xEnd, false);
		this.updatePosition(this.xStart);
		this.showTime();

		if(isFromLibrary) {
			// Show the whole graph, unless the song has its own draw mode and scale
			if(drawMode) {
				ui.controlDrawMode.value = scope.drawMode = drawMode;
			}
			scope.drawScale = scale || 0;
			this.setScopeAdjustment(0);
		}
		scope.canvasPlayButton.classList.add('canvas-initial');

		// Update the worker with the new parameters
		this.playbackSpeed = 1;
		this.sendData({
			enableCaching: this.settings.caching,
			mode: this.mode,
			playbackSpeed: this.playbackSpeed,
			resetTime: true,
			speed: this.speed,
			wave: this.wave,
			xEnd: this.xEnd,
			xStart: this.xStart
		});
		this.setSRDivisor(0);

		// Set the code in the editor. If it is changed, then setFunction() is called from there
		if(editor.value === code) {
			this.setFunction(code);
		} else {
			editor.setValue(code);
		}
		if(isFromLibrary && this.settings.autoplay) {
			this.playbackToggle(true);
		} else if(!this.precacheInterval) {
			// The song has loaded on the page load, begin warming up the cache in the background
			this.precacheInterval = setInterval(() => {
				if(this.audioCtx.state === 'running') {
					clearInterval(this.precacheInterval);
				} else if(this.settings.caching && !this.isCacheReady) {
					this.sendData({ runPrecache: true });
				}
			}, 10);
		}
	}

	// Play the song from the library
	onclickSong(elem) {
		this.loadCode(library.songs[+elem.dataset.id]);
		this.saveSettings();
	}

	// Apply the value from the counter input
	oninputTimeCounter() {
		const x = this.parseTime(ui.controlTime.value);
		ui.controlTime.blur();
		if(isNaN(x)) {
			this.showTime();
			return;
		}
		this.setX(x);
		this.playbackToggle(true);
	}

	// Handle the export to WAV form submission
	onsubmitExportWav() {
		const durationSeconds = parseFloat(ui.exportWavDuration.value) || 60;
		const isNormalize = ui.exportWavNormalize.checked;
		const sampleRate = parseInt(ui.exportWavSampleRate.value, 10) || AUDIO_RATE;
		const x = Math.max(this.xStart, Math.min(this.xEnd, this.parseTime(ui.exportWavStart.value) || 0));

		// Show the progress bar and disable the submit button during rendering
		ui.exportWavProgContainer.style.display = 'flex';
		ui.exportWavProgBarFill.style.width = '0%';
		ui.exportWavProgPercent.textContent = '0%';
		ui.exportWavProgStatus.textContent = 'Starting...';
		ui.exportWavSubmit.disabled = true;

		// The worker runs only if the audio context is active
		this.audioCtx.resume();
		// Send the export WAV request to the worker
		this.sendData({ exportWav: { durationSeconds, isNormalize, sampleRate, x } });
	}

	// Opening a modal window for exporting to WAV
	openExportWavWindow() {
		ui.exportWavProgContainer.style.display = 'none';
		ui.exportWavProgBarFill.style.width = '0%';
		ui.exportWavSubmit.disabled = false;
		ui.exportWavDuration.value = +(this.totalSamples / AUDIO_RATE).toFixed(3);
		ui.exportWavSampleRate.value = AUDIO_RATE;
		ui.exportWavStart.value = this.getTime(this.xStart);
		ui.exportWavStartUnits.textContent = this.settings.isSeconds ? 'sec' : 'x';
		ui.exportWavWindow.showModal();
	}

	// Convert the text from the counter to the value of x
	parseTime(text) {
		const value = parseNumber(text);
		return this.settings.isSeconds ? this.xStart + value * this.speed : value;
	}

	// Stop the playback and reset the time
	playbackStop() {
		this.playbackSpeed = 1;
		this.playbackToggle(false);
		this.updatePosition(this.xStart);
		this.showTime();
		this.sendData({ resetTime: true });
		scope.canvasPlayButton.classList.add('canvas-initial');
		scope.clearCanvas();
	}

	// Play/pause the playback
	playbackToggle(isPlaying, isSendData = true, speedIncrement = 0) {
		const isReverse = speedIncrement ? speedIncrement < 0 : this.playbackSpeed < 0;
		const buttonElem = isReverse ? ui.controlPlayBackward : ui.controlPlayForward;
		if(speedIncrement && buttonElem.getAttribute('disabled')) {
			return;
		}
		const multiplierElem = buttonElem.firstElementChild;
		const speed = speedIncrement ? +multiplierElem.textContent : 1;
		multiplierElem.classList.toggle('control-fast-multiplier-large', speed >= 8);
		const nextSpeed = speed === 64 ? 0 : speed * 2;
		ui.setPlayButton(ui.controlPlayBackward, isPlaying && isReverse ? nextSpeed : 1);
		ui.setPlayButton(ui.controlPlayForward, isPlaying && !isReverse ? nextSpeed : 1);
		if(speedIncrement || !isPlaying) {
			this.playbackSpeed = isPlaying ? speedIncrement * speed : Math.sign(this.playbackSpeed);
		}
		scope.canvasContainer.title = isPlaying ? 'Click to pause' :
			`Click to play${ isReverse ? ' in reverse' : '' }`;
		scope.canvasPlayButton.classList.toggle('canvas-play-backward', isReverse);
		scope.canvasPlayButton.classList.toggle('canvas-play', !isPlaying);
		scope.canvasPlayButton.classList.toggle('canvas-pause', isPlaying);
		if(isPlaying) {
			scope.canvasPlayButton.classList.remove('canvas-initial');
			if(this.audioCtx.state !== 'running') {
				this.audioCtx.resume();
			}
			if(!this.isPlaying) {
				this.playStartSample = this.sample;
				this.sampleTime = performance.now();
			}
		} else {
			this.lastProcessedSamples = undefined;
			this.lastUpdateTime = 0;
			this.updateCounter = 0;
			this.isLagging = false;
			ui.controlLag.textContent = '---';
			ui.controlLag.classList.remove('control-lag-red');
		}
		this.isPlaying = isPlaying;
		if(isSendData) {
			this.sendData({ isPlaying, playbackSpeed: this.playbackSpeed });
		}
		scope.scheduleDraw(); // Main call for drawing in the scope
	}

	// Communicating with the audio worker
	receiveData(data) {
		// The current position on the graph
		if(typeof data.sample === 'number') {
			const isMoved = data.sample !== this.sample;
			this.sample = data.sample;
			this.sampleTime = performance.now();
			this.isCacheReady = data.isCacheReady;
			if(this.isPlaying) {
				this.detectLag(data.processedSamples);
			}
			if(isMoved) {
				this.showTime();
				scope.scheduleDraw();
			}
		}

		// Output the accumulated number of cache seconds before the ball
		if(this.settings.caching && typeof data.cacheSeconds === 'number') {
			ui.setCacheCounter(data.cacheSeconds);
		}

		// If an error has arrived, display it in the error console
		if(typeof data.error === 'object') {
			editor.errorElem.textContent = `x=${ this.getTime(this.getX(this.sample)) } error: ${
				data.error.message }`;
			this.sendData({ errorDisplayed: true });
		}

		// Update the WAV rendering progress bar
		if(typeof data.exportWavProgress === 'object') {
			const { percent, status } = data.exportWavProgress;
			ui.exportWavProgBarFill.style.width = ui.exportWavProgPercent.textContent = percent + '%';
			ui.exportWavProgStatus.textContent = status;
		}

		// Finalize rendering and download the completed WAV
		if(typeof data.exportWavResult === 'object') {
			const { targetRate, wavBuffer } = data.exportWavResult;
			const url = URL.createObjectURL(new Blob([wavBuffer], { type: 'audio/wav' }));

			// Set the download link and trigger the download
			ui.downloader.href = url;
			ui.downloader.download = `mathbeat_${ targetRate }Hz.wav`;
			ui.downloader.click();

			// Kill the object URL after a delay to free up memory
			setTimeout(() => window.URL.revokeObjectURL(url), 10000);

			// Close the modal window after completion
			if(ui.exportWavWindow.open) {
				ui.exportWavWindow.close();
			}
		}
	}

	// Reset the zoom (or FFT resolution) of the visualizator scope
	resetScopeAdjustment() {
		if(scope.drawMode === 'FFT') {
			this.setFFTBins(-scope.fftSize + 10);
		} else {
			this.setScale(-scope.drawScale);
		}
	}

	// Reset the time and clear the scope
	resetTime() {
		this.updatePosition(this.xStart);
		if(this.isPlaying && this.playbackSpeed < 0) {
			this.sample = this.playStartSample = this.totalSamples - 1;
		}
		scope.clearCanvas();
		this.showTime();
		this.sendData({ resetTime: true });
	}

	// Saving the settings in the localStorage
	saveSettings() {
		this.settings.drawMode = scope.drawMode;
		this.settings.drawScale = scope.drawScale;
		this.settings.fftSize = scope.fftSize;
		this.settings.libraryFilters = library.filters;
		this.settings.showAllSongs = library.showAllSongs;
		try {
			localStorage.mathbeatSettings = JSON.stringify(this.settings);
		} catch(err) {
			console.error(`Couldn't save the settings: ${ err }`);
		}
	}

	// Save the song in the address bar
	saveUrl() {
		clearTimeout(this.urlTimer);
		const { mode, speed, wave, xEnd, xStart } = this;
		window.history.replaceState(null, '',
			getUrlFromSong({ code: editor.value, mode, speed, wave, xEnd, xStart }));
	}

	// Messaging with the audio worker
	sendData(data) {
		this.audioWorkletNode.port.postMessage(data);
	}

	// Apply the syntax highlighting style
	setCodeStyle(value) {
		if(value === undefined) {
			value = this.defaultSettings.codeStyle;
		}
		this.settings.codeStyle = value;
		document.documentElement.dataset.syntax = value;
		document.documentElement.dataset.syntaxType = value.endsWith('Light') ? 'light' : 'dark';
	}

	// Apply color for the Diagram mode in the scope
	setColorDiagram(value) {
		if(value === undefined) {
			value = this.defaultSettings.colorDiagram;
		}
		this.settings.colorDiagram = value;
		ui.controlColorDiagram.value = value;
		ui.controlColorDiagramInfo.innerHTML = scope.getColorTest('colorDiagram', value);
	}

	// Apply colors for the left and right channels in the scope
	setColorStereo(value) {
		// value: Red=0, Green=1, Blue=2
		if(value === undefined) {
			value = this.defaultSettings.colorStereo;
		}
		this.settings.colorStereo = value;
		ui.controlColorStereo.value = value;
		switch(value) {
		// [Left, Right1, Right2]
		case 0:
			scope.colorChannels = [0, 1, 2];
			break;
		case 2:
			scope.colorChannels = [2, 0, 1];
			break;
		default:
			scope.colorChannels = [1, 0, 2];
		}
		if(scope.colorWaveform) {
			scope.setStereoColors();
			scope.clearLayers();
		}
	}

	// Apply color for the ball and time cursor in the scope
	setColorTimeCursor(value) {
		if(value === undefined) {
			value = this.defaultSettings.colorTimeCursor;
		}
		this.settings.colorTimeCursor = value;
		ui.controlColorTimeCursor.value = value;
		scope.canvasTimeCursor.style.borderLeft = '2px solid ' + value;
		scope.colorTimeCursor = value;
		scope.scheduleDraw();
	}

	// Apply color for the graph and points in the scope
	setColorWaveform(value) {
		if(value === undefined) {
			value = this.defaultSettings.colorWaveform;
		}
		this.settings.colorWaveform = value;
		ui.controlColorWaveform.value = value;
		ui.controlColorWaveformInfo.innerHTML = scope.getColorTest('colorWaveform', value);
		scope.setStereoColors();
	}

	// Set x or seconds for the counter
	setCounterUnits() {
		ui.controlTimeUnits.textContent = this.settings.isSeconds ? 'sec' : 'x';
		this.showTime();
	}

	// Apply a drawing mode for the visualizer scope
	setDrawMode(drawMode) {
		scope.drawMode = drawMode;
		this.setScopeAdjustment(0);
		scope.clearLayers();
	}

	// Apply the FFT resolution for the FFT mode in the visualizer scope
	setFFTBins(amount, buttonElem) {
		if(buttonElem?.getAttribute('disabled')) {
			return;
		}
		scope.setFFTSize(scope.fftSize + amount);
		scope.setFFTAnalyzer();
		scope.scheduleDraw();
		ui.setControlScale(scope.fftSize >= 15, scope.fftSize <= 6,
			scope.fftSize < 10 ? 2 ** scope.fftSize : `2<sup>${ scope.fftSize }</sup>`);
	}

	// Check the text of the formula and apply it
	setFunction(code) {
		ui.setCodeSize(code);
		try {
			scope.setFormula(code);
		} catch(err) {
			editor.errorElem.textContent = `error: ${ getErrorText(err, code) }`;
			return; // The previous formula continues to play
		}
		editor.errorElem.textContent = '';
		this.isCacheReady = false;
		this.sendData({ errorDisplayed: true, setFunction: code });
		this.updateUrl();
	}

	// Apply the playback mode: Pitch, Notes, etc
	setMode(mode) {
		this.mode = scope.mode = mode;
		ui.controlWave.disabled = mode === 'Waveform';
		scope.updateRange();
		this.isCacheReady = false;
		this.sendData({ mode });
		this.updateUrl();
	}

	// Apply the start and the end of the graph
	setRange(xStart, xEnd, isSendData = true) {
		if(isFinite(xStart) && isFinite(xEnd) && xEnd > xStart) {
			const x = this.getX(this.sample);
			this.xStart = xStart;
			this.xEnd = xEnd;
			this.updatePosition(x);
			scope.setRange(xStart, xEnd);
			scope.toggleTimeCursor();
			scope.clearCanvas();
			if(isSendData) {
				this.isCacheReady = false;
				this.sendData({ xEnd, xStart });
				this.updateUrl();
			}
		}
		// Restore the previous values if the new ones are wrong
		ui.controlXStart.value = formatNumber(this.xStart).replace('-', '−');
		ui.controlXEnd.value = formatNumber(this.xEnd).replace('-', '−');
	}

	// Apply the zoom factor for the visualizer scope
	setScale(amount, buttonElem) {
		if(buttonElem?.getAttribute('disabled')) {
			return;
		}
		const scale = scope.drawScale = Math.min(Math.max(scope.drawScale + amount, -20), 3);
		scope.toggleTimeCursor();
		scope.scheduleDraw();
		ui.setControlScale(scale <= -20, scale >= 3, scale > 0 ? `1/${ 2 ** scale }x` :
			scale > -10 ? 2 ** -scale + 'x' : `2<sup>${ -scale }</sup>`);
	}

	// Apply the zoom factor or FFT resolution in the visualizer scope
	setScopeAdjustment(amount, buttonElem) {
		if(scope.drawMode === 'FFT') {
			ui.controlScaleDown.title = 'Use more FFT bins';
			ui.controlScaleUp.title = 'Use less FFT bins';
			ui.controlScale.title = 'FFT bins. Click to reset to 1024';
			this.setFFTBins(-amount, buttonElem);
			scope.toggleTimeCursor();
		} else {
			ui.controlScaleDown.title = 'Zoom in the graph';
			ui.controlScaleUp.title = 'Zoom out the graph';
			ui.controlScale.title = 'Graph zoom factor. Click to reset to 1.';
			this.setScale(amount, buttonElem);
		}
	}

	// Apply the speed: how many units of x are passed per second
	setSpeed(speed, isSendData = true) {
		if(speed > 0 && isFinite(speed)) {
			const x = this.getX(this.sample);
			this.speed = Math.max(1e-3, Math.min(1e6, speed));
			this.updatePosition(x);
			scope.toggleTimeCursor();
			if(isSendData) {
				this.isCacheReady = false;
				this.sendData({ speed: this.speed });
				this.updateUrl();
			}
		}
		ui.controlSpeed.value = ui.controlSpeedSelect.value = formatNumber(this.speed);
		ui.controlSpeed.blur();
		ui.controlSpeedSelect.blur();
	}

	// Apply the sample rate divisor value
	setSRDivisor(increment) {
		const value = (this.settings.srDivisor || 1) + increment;
		if(value === 0) {
			return;
		}
		this.settings.srDivisor = value;
		ui.controlSRDivisor.textContent = value;
		this.sendData({ srDivisor: value });
	}

	// Apply site style
	setThemeStyle(value, isInit) {
		if(value === undefined) {
			value = this.defaultSettings.themeStyle;
		}
		if(!isInit) {
			let colorCursor = '#80c0ff';
			let colorDiagram = '#0080ff';
			let colorStereo = 1; // Red=0, Green=1, Blue=2
			let { codeStyle } = this.defaultSettings;
			switch(value) {
			case 'Blue Dark':
				codeStyle = 'Github Dark';
				break;
			case 'Cake Dark':
				colorCursor = '#40ffff';
				colorDiagram = '#c000c0';
				colorStereo = 0;
				codeStyle = 'Monokai';
				break;
			case 'Dusk Dark':
				codeStyle = 'One Dark';
				break;
			case 'Green Dark':
				colorCursor = '#00ffa8';
				colorDiagram = '#00a080';
				codeStyle = 'Retro Green';
				break;
			case 'Orange Dark':
				colorCursor = '#ffff80';
				colorDiagram = '#8000ff';
				colorStereo = 0;
				codeStyle = 'Github v2 Dark';
				break;
			case 'Purple Dark':
				colorCursor = '#ff50ff';
				colorDiagram = '#a040ff';
				colorStereo = 0;
				codeStyle = 'Atom Dark';
				break;
			case 'Teal Dark':
				colorCursor = '#80c0ff';
				colorDiagram = '#00a0c0';
				codeStyle = 'VSCode Dark';
				break;
			case 'Default Light':
				codeStyle = 'Atom Light';
				break;
			case 'Blue Light':
				codeStyle = 'Github Light';
				break;
			case 'Green Light':
				codeStyle = 'VSCode Light';
				break;
			}
			this.setCodeStyle(codeStyle);
			ui.controlCodeStyle.value = codeStyle;
			this.setColorStereo(colorStereo);
			ui.controlColorWaveformInfo.innerHTML = scope.getColorTest('colorWaveform');
			this.setColorDiagram(colorDiagram);
			this.setColorTimeCursor(colorCursor);
		}
		this.settings.themeStyle = value;
		document.documentElement.dataset.playerTheme = value;
		document.documentElement.dataset.themeType = value.endsWith('Light') ? 'light' : 'dark';
	}

	// Apply the volume value
	setVolume(volumeValue = NaN) {
		if(isNaN(volumeValue)) {
			volumeValue = ui.controlVolume.value / ui.controlVolume.max;
		}
		this.settings.volume = volumeValue;
		ui.controlVolume.value = volumeValue;
		ui.controlVolume.title = `Volume: ${ (volumeValue * 100).toFixed(2) }%`;
		this.audioGain.gain.value = volumeValue * volumeValue;
	}

	// Apply the wave shape
	setWave(wave) {
		this.wave = wave;
		this.sendData({ wave });
		this.updateUrl();
	}

	// Move the ball
	setX(x) {
		this.updatePosition(Math.max(this.xStart, Math.min(this.xEnd, x)));
		scope.canvasPlayButton.classList.remove('canvas-initial');
		scope.clearCanvas();
		this.showTime();
		this.sendData({ x });
	}

	// Update the counter, unless the user is typing there
	showTime() {
		if(document.activeElement !== ui.controlTime) {
			ui.controlTime.value = this.getTime(this.getX(this.sample)).replace('-', '−');
		}
	}

	// Toggle autoplay songs checkbox in settings
	toggleAutoplay(isEnable) {
		if(typeof isEnable !== 'boolean') {
			isEnable = this.defaultSettings.autoplay;
		}
		this.settings.autoplay = isEnable;
		ui.controlAutoplay.checked = isEnable;
	}

	// Toggle songs caching
	toggleCaching(isEnable) {
		if(typeof isEnable !== 'boolean') {
			isEnable = this.defaultSettings.caching;
		}
		this.settings.caching = isEnable;
		ui.controlCacheToggle.textContent = isEnable ? '✔' : '✖';
		ui.controlCacheCounter.textContent = isEnable ? '0.0s' : '---';
		this.isCacheReady = false;
		this.sendData({ enableCaching: isEnable });
	}

	// Toggle showing of the graph ahead of the ball
	togglePreview(isEnable) {
		this.settings.preview = scope.isPreview = ui.controlPreview.checked = !!isEnable;
		scope.scheduleDraw();
	}

	// Toggle showing of the math signs in formulas
	toggleSigns(isEnable) {
		this.settings.mathSigns = library.isMathSigns = ui.controlSigns.checked = !!isEnable;
		editor.toggleSigns(isEnable);
	}

	// Update the library filters based on the current selections
	updateLibraryFilters() {
		this.settings.libraryFilters = library.filters = ui.getLibraryFilters();
	}

	// Keep the same x after changing of the speed or range
	updatePosition(x) {
		const sample = Math.round((x - this.xStart) / this.speed * AUDIO_RATE);
		this.sample = sample >= 0 && sample < this.totalSamples ? sample : 0;
		this.sampleTime = performance.now();
		this.playStartSample = this.sample;
	}

	// Browsers limit the number of address bar changes, so don't do it on each pressed key
	updateUrl() {
		clearTimeout(this.urlTimer);
		this.urlTimer = setTimeout(() => this.saveUrl(), 250);
	}
}();
