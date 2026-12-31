import { compile } from './formula.mjs';

const mod = (a, b) => (a % b + b) % b;

// Colors of the second and next curves. The first one has the color from settings
const CURVE_COLORS = ['#ffd23f', '#3ddc97', '#ff70a6', '#70d6ff', '#c59bff', '#ff9770'];
const COLUMN_SAMPLES = 8; // Points of the graph for each pixel column

// Get a round step for the grid: 1, 2, 5, 10, 20, 50, …
function getGridStep(range, maxLines) {
	const rough = range / maxLines;
	const power = 10 ** Math.floor(Math.log10(rough));
	const ratio = rough / power;
	return (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * power;
}

function createCanvas() {
	const canvas = document.createElement('canvas');
	return { canvas, ctx: canvas.getContext('2d') };
}

export class Scope {
	constructor() {
		// Default settings
		this.drawMode = 'Combined';
		this.drawScale = 0; // Zoom: 0 for the whole graph, -1 for a half of it, 1 for twice as much
		this.isPreview = true; // Show the graph ahead of the ball
		this.isStopped = true; // Nothing is shown until the song is played, and after the stop

		// Formula and its range
		this.formula = null;
		this.mode = 'Pitch';
		this.xStart = -8;
		this.xEnd = 8;
		this.yMin = -1;
		this.yMax = 1;

		// The visible part of the graph, calculated once and then only shown on each frame
		this.columnsDone = 0; // Columns calculated so far
		this.errorColumns = null; // Columns where the formula has failed
		this.point = null; // Buffer for the formula output
		this.values = null; // Values of y: [left, right] for each curve in each point
		this.viewStart = NaN;
		this.viewWidth = NaN;
		this.curveLayer = null;
		this.diagramLayer = null;
		this.pixelRatio = 1;

		// The part of the graph, which was already played
		this.isFinishedOnce = false;
		this.lastX = NaN;
		this.seenFrom = NaN;
		this.seenTo = NaN;

		// Canvas
		this.canvasContainer = null;
		this.canvasCtx = null;
		this.canvasElem = null;
		this.canvasHeight = 256;
		this.canvasPlayButton = null;
		this.canvasTimeCursor = null;
		this.canvasWidth = 1024;
		this.isDrawScheduled = false;

		// Colors
		this.colorChannels = null;
		this.colorDiagram = null;
		this.colorStereoRGB = [null, null];
		this.colorTimeCursor = '#80bbff';
		this.colorWaveform = null;

		// FFT visualizer
		this.analyser = [null, null];
		this.analyserData = [null, null];
		this.fftGridCanvas = null;
		this.fftSize = 10;
		this.fftXTable = null;
		this.maxDecibels = -10;
		this.minDecibels = -120;
	}

	// The ball and the cursor are not visible if the graph is passed too fast
	get isBallVisible() {
		return this.viewWidth / globalThis.mathbeat.speed > .3;
	}

	// Remove traces of the ball
	clearCanvas() {
		this.isFinishedOnce = false;
		this.lastX = this.seenFrom = this.seenTo = NaN;
		this.scheduleDraw();
	}

	// Recalculate the visible part of the graph
	clearLayers() {
		this.viewStart = NaN;
		this.scheduleDraw();
	}

	// Calculate the visible part of the graph. Heavy formulas are calculated in several frames
	calculateView() {
		const { canvasWidth: width, columnsDone, formula, point, values, viewStart, viewWidth } = this;
		if(!formula || columnsDone >= width) {
			return;
		}
		const stride = formula.outputs.length * 2;
		const xStep = viewWidth / (width * COLUMN_SAMPLES);
		const endTime = performance.now() + 10;
		let column = columnsDone;
		for(; column < width && (column % 16 || performance.now() < endTime); ++column) {
			for(let i = 0; i < COLUMN_SAMPLES; ++i) {
				const idx = column * COLUMN_SAMPLES + i;
				try {
					formula.evaluate(viewStart + idx * xStep, point);
				} catch{
					point.fill(NaN);
					this.errorColumns[column] = 1;
				}
				for(let j = 0; j < stride; j += 2) {
					values[idx * stride + j] = point[j / 2 * 3];
					values[idx * stride + j + 1] = point[j / 2 * 3 + 1];
				}
			}
		}
		this.columnsDone = column;
		this.drawDiagramLayer(columnsDone, column);
		this.drawCurveLayer(columnsDone, column);
	}

	drawAxes(ctx) {
		const { canvasHeight: height, canvasWidth: width, viewStart, viewWidth, yMax, yMin } = this;
		const getX = x => (x - viewStart) / viewWidth * width;
		const getY = y => height * (1 - (y - yMin) / (yMax - yMin));
		const xAxisY = getY(0);
		const yAxisX = getX(0);
		ctx.font = '10px sans-serif';
		ctx.lineWidth = 1;

		// Grid with numbers
		const xGridStep = getGridStep(viewWidth, width / 60);
		const yGridStep = getGridStep(yMax - yMin, 5);
		const getLabel = (value, step) => `${ +value.toFixed(Math.max(0, -Math.floor(Math.log10(step)))) }`
			.replace('-', '−');
		ctx.strokeStyle = '#fff2';
		ctx.fillStyle = '#fff9';
		ctx.beginPath();
		const labelY = Math.min(height - 4, Math.max(10, xAxisY + 11));
		for(let i = Math.ceil(viewStart / xGridStep); i * xGridStep < viewStart + viewWidth; ++i) {
			const x = Math.round(getX(i * xGridStep)) + .5;
			if(i) {
				ctx.moveTo(x, 0);
				ctx.lineTo(x, height);
				if(x > 8 && x < width - 24) {
					ctx.fillText(getLabel(i * xGridStep, xGridStep), x + 3, labelY);
				}
			}
		}
		const isYAxisVisible = yAxisX > 0 && yAxisX < width - 30;
		for(let i = Math.ceil(yMin / yGridStep); i * yGridStep < yMax; ++i) {
			const y = Math.round(getY(i * yGridStep)) + .5;
			if(i) {
				ctx.moveTo(0, y);
				ctx.lineTo(width, y);
				if(y > 14 && y < height - 4) {
					ctx.fillText(getLabel(i * yGridStep, yGridStep), isYAxisVisible ? yAxisX + 4 : 3, y - 3);
				}
			}
		}
		ctx.stroke();

		// Axes with arrows
		ctx.strokeStyle = ctx.fillStyle = '#c5c8c6';
		ctx.font = 'italic 16px "Times New Roman", serif';
		if(xAxisY >= 0 && xAxisY <= height) {
			const y = Math.min(height - 1, Math.round(xAxisY)) + .5;
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(width - 6, y);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(width, y);
			ctx.lineTo(width - 9, y - 4);
			ctx.lineTo(width - 9, y + 4);
			ctx.fill();
			ctx.fillText('x', width - 12, y > 20 ? y - 8 : y + 16);
		}
		if(yAxisX >= 0 && yAxisX <= width) {
			const x = Math.round(yAxisX) + .5;
			ctx.beginPath();
			ctx.moveTo(x, height);
			ctx.lineTo(x, 6);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(x, 0);
			ctx.lineTo(x - 4, 9);
			ctx.lineTo(x + 4, 9);
			ctx.fill();
			ctx.fillText('y', x < 20 ? x + 8 : x - 14, 12);
		}
	}

	// Draw the ball for each curve
	drawBalls(ctx, x) {
		const { canvasHeight: height, canvasWidth: width, formula, point, viewStart, viewWidth, yMax, yMin } = this;
		try {
			formula.evaluate(x, point);
		} catch{
			return;
		}
		const ballX = (x - viewStart) / viewWidth * width;
		for(let i = 0, len = formula.outputs.length; i < len; ++i) {
			for(let ch = 0; ch < (formula.isStereo ? 2 : 1); ++ch) {
				const ballY = height * (1 - (point[i * 3 + ch] - yMin) / (yMax - yMin));
				if(!(ballY > -20 && ballY < height + 20)) {
					continue; // Silence, or too high
				}
				ctx.globalAlpha = .35;
				ctx.fillStyle = this.colorTimeCursor;
				ctx.beginPath();
				ctx.arc(ballX, ballY, 12, 0, 2 * Math.PI);
				ctx.fill();
				ctx.globalAlpha = 1;
				ctx.fillStyle = this.getCurveColor(i, ch);
				ctx.beginPath();
				ctx.arc(ballX, ballY, 5, 0, 2 * Math.PI);
				ctx.fill();
			}
		}
	}

	// Draw the calculated columns: lines or points
	drawCurveLayer(from, to) {
		const { canvasHeight: height, formula, values, yMax, yMin } = this;
		const { ctx } = this.curveLayer;
		const isPoints = this.drawMode === 'Points';
		const curvesCount = formula.outputs.length;
		const stride = curvesCount * 2;
		const yScale = height / (yMax - yMin);
		ctx.lineWidth = 2;
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		for(let curve = curvesCount - 1; curve >= 0; --curve) {
			for(let ch = formula.isStereo ? 1 : 0; ch >= 0; --ch) {
				ctx.strokeStyle = ctx.fillStyle = this.getCurveColor(curve, ch);
				ctx.beginPath();
				let isDrawing = false;
				let lastY = 0;
				// Start from the previous point to have no gaps between the parts
				for(let i = Math.max(0, from * COLUMN_SAMPLES - 1); i < to * COLUMN_SAMPLES; ++i) {
					const value = values[i * stride + curve * 2 + ch];
					if(isNaN(value)) {
						isDrawing = false;
						continue;
					}
					const x = i / COLUMN_SAMPLES;
					// Limit the coordinates, because functions like tan(x) are going to infinity
					const y = Math.max(-height, Math.min(2 * height, (yMax - value) * yScale));
					if(isPoints) {
						if(!(i % (COLUMN_SAMPLES / 2))) {
							ctx.rect(x - .5, y - .5, 1.5, 1.5);
						}
						continue;
					}
					if(!isDrawing) {
						ctx.moveTo(x, y);
						ctx.lineTo(x + .01, y); // A single point should be visible too
						isDrawing = true;
					} else if(Math.abs(y - lastY) > .1 || !(i % COLUMN_SAMPLES)) {
						ctx.lineTo(x, y);
					} else {
						continue;
					}
					lastY = y;
				}
				if(isPoints) {
					ctx.fill();
				} else {
					ctx.stroke();
				}
			}
		}
	}

	// Draw the calculated columns: the higher y is, the brighter the column.
	// Rows show the points inside of a column, so that fast changes make patterns
	drawDiagramLayer(from, to) {
		if(to <= from) {
			return;
		}
		const { canvasHeight: height, colorChannels, colorDiagram, formula, values, yMax, yMin } = this;
		const curvesCount = formula.outputs.length;
		const stride = curvesCount * 2;
		const imageData = this.diagramLayer.ctx.createImageData(to - from, height);
		const { data } = imageData;
		const bandHeight = height / curvesCount; // Each curve has its own band
		for(let y = 0; y < height; ++y) {
			const curve = Math.min(curvesCount - 1, Math.floor(y / bandHeight));
			const sample = Math.floor(y / height * COLUMN_SAMPLES);
			for(let column = from; column < to; ++column) {
				let dIdx = (y * (to - from) + column - from) * 4;
				if(this.errorColumns[column]) {
					data[dIdx] = 100;
					data[dIdx + 3] = 255;
					continue;
				}
				const idx = (column * COLUMN_SAMPLES + sample) * stride + curve * 2;
				for(let i = 0; i < 3; ++i) {
					const value = values[idx + (i === colorChannels[0] ? 0 : 1)];
					data[dIdx++] = isNaN(value) ? 0 : Math.max(0, Math.min(1, (value - yMin) / (yMax - yMin))) *
						colorDiagram[i];
				}
				data[dIdx] = 255;
			}
		}
		this.diagramLayer.ctx.putImageData(imageData, from, 0);
	}

	drawFFT(ctx) {
		const width = this.canvasWidth;
		const height = this.canvasHeight;

		// Initialize the table on the first run, in case it wasn't called at startup
		if(!this.fftXTable || this.fftXTable.length !== this.analyser[0].frequencyBinCount) {
			this.updateFFTLookUpTable();
		}

		// Rendering the grid and labels via offscreen canvas
		if(!this.fftGridCanvas) {
			this.fftGridCanvas = document.createElement('canvas');
			this.fftGridCanvas.width = width * this.pixelRatio;
			this.fftGridCanvas.height = height * this.pixelRatio;
			const gCtx = this.fftGridCanvas.getContext('2d');
			gCtx.scale(this.pixelRatio, this.pixelRatio);
			gCtx.beginPath();
			gCtx.strokeStyle = '#444';
			gCtx.fillStyle = '#faca63';
			gCtx.font = '11px monospace';

			// Vertical grid and Hz labels
			let freq = 10; // Start building from 10Hz
			const minFreq = Math.max(48000 / 2 ** this.fftSize, 10);
			const maxFreq = 24000; // audioCtx.sampleRate / 2 = 48000 / 2
			const logMaxMin = Math.log(maxFreq / minFreq);
			while(freq <= maxFreq) {
				for(let i = 1; i < 10; ++i) {
					const curFreq = freq * i;
					if(curFreq > maxFreq) {
						break;
					}
					const x = width * Math.log(curFreq / minFreq) / logMaxMin;
					gCtx.moveTo(x, 0);
					gCtx.lineTo(x, height);
					if(i < 4 || i === 5) {
						gCtx.fillText(freq < 1000 ? curFreq + 'Hz' : curFreq / 1000 + 'kHz', x + 1, 10);
					}
				}
				freq *= 10;
			}

			// Horizontal grid and dB labels
			const dbRange = this.maxDecibels - this.minDecibels;
			for(let i = 10; i <= dbRange; i += 10) {
				const y = (i * height) / dbRange;
				if(i < dbRange) {
					gCtx.moveTo(0, y);
					gCtx.lineTo(width, y);
				}
				gCtx.fillText(this.maxDecibels - i + 'dB', 1, y - 2);
			}
			gCtx.stroke();
		}
		ctx.drawImage(this.fftGridCanvas, 0, 0, width, height);

		// Plotting the frequency graph (using a look-up table)
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineWidth = 1;
		const isStereo = !!this.formula?.isStereo;
		let chIdx = isStereo ? 2 : 1;
		const xTable = this.fftXTable;
		while(chIdx--) {
			const data = this.analyserData[chIdx];
			this.analyser[chIdx].getByteFrequencyData(data);
			ctx.beginPath();
			ctx.strokeStyle = isStereo ? this.colorStereoRGB[chIdx] : `rgb(${ this.colorWaveform.join(',') })`;
			// Handle the first point separately to avoid a check inside the loop
			ctx.moveTo(0, height * (1 - data[0] / 256));
			for(let i = 1, len = data.length; i < len; ++i) {
				ctx.lineTo(xTable[i], height * (1 - data[i] / 256));
			}
			ctx.stroke();
		}
		ctx.globalCompositeOperation = 'source-over';
	}

	// Main drawing function
	drawGraphics() {
		const ctx = this.canvasCtx;
		const width = this.canvasWidth;
		const height = this.canvasHeight;
		ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
		ctx.globalAlpha = 1;
		ctx.clearRect(0, 0, width, height);
		if(this.isStopped) {
			// Prepare the graph in advance to show it at once when the playback starts
			if(this.drawMode !== 'FFT') {
				this.updateView(globalThis.mathbeat.getCurrentX());
				this.calculateView();
			}
			return;
		}
		if(this.drawMode === 'FFT') {
			this.drawFFT(ctx);
			return;
		}
		const x = globalThis.mathbeat.getCurrentX();
		this.updateView(x);
		this.updateSeen(x, globalThis.mathbeat.playbackSpeed);
		if(!this.formula) {
			this.drawAxes(ctx);
			return;
		}
		this.calculateView();

		// Show the part of a layer between two values of x
		const { viewStart, viewWidth } = this;
		const drawLayer = ({ canvas }, from, to) => {
			const left = Math.max(0, (from - viewStart) / viewWidth * width);
			const right = Math.min(width, (to - viewStart) / viewWidth * width);
			const ratio = canvas.width / width;
			if(right > left) {
				ctx.drawImage(canvas, left * ratio, 0, (right - left) * ratio, canvas.height,
					left, 0, right - left, height);
			}
		};
		const isDiagram = this.drawMode === 'Diagram' || this.drawMode === 'Combined';
		const isCurve = this.drawMode !== 'Diagram';
		const { isBallVisible } = this;
		const seenFrom = isBallVisible ? this.seenFrom : viewStart;
		const seenTo = isBallVisible ? this.seenTo : viewStart + viewWidth;
		if(isDiagram) {
			drawLayer(this.diagramLayer, seenFrom, seenTo);
		}
		this.drawAxes(ctx);
		if(this.isPreview || this.isFinishedOnce) {
			ctx.globalAlpha = .3;
			drawLayer(isCurve ? this.curveLayer : this.diagramLayer, viewStart, viewStart + viewWidth);
			ctx.globalAlpha = 1;
		}
		if(isCurve) {
			drawLayer(this.curveLayer, seenFrom, seenTo);
		}
		if(isBallVisible) {
			this.canvasTimeCursor.style.left = (x - viewStart) / viewWidth * 100 + '%';
			this.drawBalls(ctx, x);
		}
	}

	// Get color for the curve and channel
	getCurveColor(curve, ch) {
		return this.formula.isStereo ? this.colorStereoRGB[ch] : curve ?
			CURVE_COLORS[(curve - 1) % CURVE_COLORS.length] : `rgb(${ this.colorWaveform.join(',') })`;
	}

	// Stereo colors indicators
	getColorTest(colorMode, newValue) {
		if(newValue) {
			this[colorMode] = [
				parseInt(newValue.slice(1, 3), 16),
				parseInt(newValue.slice(3, 5), 16),
				parseInt(newValue.slice(5, 7), 16)];
			if(this.canvasElem) {
				this.clearLayers();
			}
		}
		let rgbTxt, leftColor, rightColor;
		const value = this[colorMode];
		const c = this.colorChannels;
		switch(c[0]) {
		case 0:
			rgbTxt = ['R', 'G', 'B']; // [Left, Rigtht1, Right2]
			leftColor = `${ value[c[0]] }, 0, 0`;
			rightColor = `0, ${ value[c[1]] }, ${ value[c[2]] }`;
			break;
		case 2:
			rgbTxt = ['B', 'R', 'G'];
			leftColor = `0, 0, ${ value[c[0]] }`;
			rightColor = `${ value[c[1]] }, ${ value[c[2]] }, 0`;
			break;
		default:
			rgbTxt = ['G', 'R', 'B'];
			leftColor = `0, ${ value[c[0]] }, 0`;
			rightColor = `${ value[c[1]] }, 0, ${ value[c[2]] }`;
		}
		return `[ Left <span class="control-color-test" style="background: rgb(${ leftColor });"></span>
			${ rgbTxt[0] }=${ value[c[0]] }, Right
			<span class="control-color-test" style="background: rgb(${ rightColor });"></span>
			${ rgbTxt[1] }=${ value[c[1]] } + ${ rgbTxt[2] }=${ value[c[2]] } ]`;
	}

	// Initialization of canvas elements and window resize handling
	initElements() {
		this.canvasContainer = document.getElementById('canvas-container');
		this.canvasElem = document.getElementById('canvas-main');
		this.canvasCtx = this.canvasElem.getContext('2d');
		this.canvasPlayButton = document.getElementById('canvas-play');
		this.canvasTimeCursor = document.getElementById('canvas-timecursor');
		this.curveLayer = createCanvas();
		this.diagramLayer = createCanvas();
		this.onresizeWindow();
		window.addEventListener('resize', () => this.onresizeWindow());
	}

	// Adapting the visualizer when the window is resized
	onresizeWindow() {
		const isSmallWindow = window.innerWidth <= 768 || window.innerHeight <= 768;
		this.canvasWidth = isSmallWindow ? 512 : 1024;
		this.pixelRatio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
		this.canvasElem.width = this.canvasWidth * this.pixelRatio;
		this.canvasElem.height = this.canvasHeight * this.pixelRatio;
		this.updateFFTLookUpTable();
		this.clearLayers();
	}

	// Draw on the next frame. While playing, this is repeated constantly
	scheduleDraw() {
		if(this.isDrawScheduled || !this.canvasCtx) {
			return;
		}
		this.isDrawScheduled = true;
		window.requestAnimationFrame(() => {
			this.isDrawScheduled = false;
			this.drawGraphics();
			if(globalThis.mathbeat.isPlaying ||
				this.formula && this.drawMode !== 'FFT' && this.columnsDone < this.canvasWidth
			) {
				this.scheduleDraw();
			}
		});
	}

	// FFT analyzer initializion
	setFFTAnalyzer() {
		this.analyser[0].fftSize = this.analyser[1].fftSize = 2 ** this.fftSize;
		this.analyserData = [
			new Uint8Array(this.analyser[0].frequencyBinCount),
			new Uint8Array(this.analyser[1].frequencyBinCount)];
		this.updateFFTLookUpTable();
	}

	// Size of FFT bins
	setFFTSize(value) {
		this.fftSize = Math.min(Math.max(value, 6), 15);
	}

	// Compile the formula and prepare its graph. Throws an error if it is wrong
	setFormula(code) {
		const formula = compile(code);
		const point = new Float64Array(formula.size);
		formula.evaluate(this.xStart, point); // Check for the runtime errors
		this.formula = formula;
		this.point = point;
		this.updateRange();
	}

	setRange(xStart, xEnd) {
		this.xStart = xStart;
		this.xEnd = xEnd;
		this.updateRange();
	}

	// Hide or show everything in the scope, except for the play button
	setStopped(isStopped) {
		this.isStopped = isStopped;
		this.canvasPlayButton.classList.toggle('canvas-initial', isStopped);
		this.toggleTimeCursor();
		this.scheduleDraw();
	}

	// Stereo colors calculatinon
	setStereoColors() {
		const ch = this.colorChannels;
		const colorLeft = [0, 0, 0];
		const colorRight = [0, 0, 0];
		colorLeft[ch[0]] = this.colorWaveform[ch[0]];
		colorRight[ch[1]] = this.colorWaveform[ch[1]];
		colorRight[ch[2]] = this.colorWaveform[ch[2]];
		this.colorStereoRGB = [`rgb(${ colorLeft.join(',') })`, `rgb(${ colorRight.join(',') })`];
	}

	// Toggling the time cursor
	toggleTimeCursor() {
		const viewWidth = (this.xEnd - this.xStart) * 2 ** this.drawScale;
		if(viewWidth !== this.viewWidth) {
			this.viewWidth = viewWidth;
			this.clearLayers();
		}
		this.canvasTimeCursor.classList.toggle('hidden',
			this.isStopped || this.drawMode === 'FFT' || !this.isBallVisible);
	}

	// FFT coordinates pre-calculation
	updateFFTLookUpTable() {
		const minFreq = Math.max(48000 / 2 ** this.fftSize, 10);
		const maxFreq = 24000;
		const ratio = maxFreq / minFreq;
		const logRatio = Math.log(ratio);
		const width = this.canvasWidth;
		const len = this.analyser[0].frequencyBinCount;
		this.fftXTable = new Float32Array(len);
		for(let i = 1; i < len; ++i) {
			// Precalculate the X coordinate for each frequency bin
			const x = width * Math.log((i / len) * ratio) / logRatio;
			this.fftXTable[i] = x < 0 ? 0 : x;
		}
		// Reset the grid's offscreen canvas so it gets redrawn to the new dimensions
		this.fftGridCanvas = null;
	}

	// Choose the range of y, so that the most part of the graph is visible
	updateRange() {
		this.clearLayers();
		const { formula, point, xEnd, xStart } = this;
		if(this.mode === 'Waveform') {
			[this.yMin, this.yMax] = [-1.15, 1.15];
			return;
		}
		const values = [];
		const endTime = performance.now() + 30;
		// Points are spread evenly over the whole graph, even if there is not enough time for all of them
		for(let i = 0; formula && i < 4096 && (i % 64 || performance.now() < endTime); ++i) {
			try {
				formula.evaluate(xStart + mod(i * .6180339887498949, 1) * (xEnd - xStart), point);
			} catch{
				continue;
			}
			for(let j = 0, len = formula.outputs.length * 3; j < len; j += 3) {
				if(isFinite(point[j])) {
					values.push(point[j]);
				}
				if(formula.isStereo && isFinite(point[j + 1])) {
					values.push(point[j + 1]);
				}
			}
		}
		if(!values.length) {
			[this.yMin, this.yMax] = [-1, 1];
			return;
		}
		values.sort((a, b) => a - b);
		// Skip the rare high peaks, like in tan(x)
		const getPart = part => values[Math.round(part * (values.length - 1))];
		const low = getPart(.03);
		const high = getPart(.97);
		const margin = (high - low) * .75;
		let min = Math.max(getPart(0), low - margin);
		let max = Math.min(getPart(1), high + margin);
		// Show the x axis if it is not too far
		const range = max - min || Math.abs(max) || 1;
		if(min > 0 && min < range * 1.5 || min === max) {
			min = Math.min(min, 0);
		}
		if(max < 0 && max > -range * 1.5 || min === max) {
			max = Math.max(max, 0);
		}
		if(min === max) {
			min--;
			max++;
		}
		this.yMin = min - (max - min) * .1;
		this.yMax = max + (max - min) * .1;
	}

	// Remember which part of the graph was already played
	updateSeen(x, playbackSpeed) {
		const { lastX, viewStart, viewWidth } = this;
		if(x === lastX) {
			return;
		}
		const isForward = playbackSpeed > 0;
		if(isNaN(lastX) || isNaN(this.seenFrom)) {
			this.seenFrom = this.seenTo = x;
		} else if(isForward ? x < lastX : x > lastX) { // The next loop
			this.isFinishedOnce = true;
			this.seenFrom = isForward ? viewStart : x;
			this.seenTo = isForward ? x : viewStart + viewWidth;
		} else {
			this.seenFrom = Math.min(this.seenFrom, x);
			this.seenTo = Math.max(this.seenTo, x);
		}
		this.lastX = x;
	}

	// Find the visible part of the graph. If zoomed in, it is divided into pages
	updateView(x) {
		const { drawScale, xEnd, xStart } = this;
		const viewWidth = (xEnd - xStart) * 2 ** drawScale;
		const viewStart = drawScale < 0 ? xStart + Math.floor((x - xStart) / viewWidth) * viewWidth :
			(xStart + xEnd - viewWidth) / 2;
		if(viewStart === this.viewStart && viewWidth === this.viewWidth) {
			return;
		}
		this.viewStart = viewStart;
		this.viewWidth = viewWidth;
		this.columnsDone = 0;
		const width = this.canvasWidth;
		const height = this.canvasHeight;
		const { canvas, ctx } = this.curveLayer;
		canvas.width = width * this.pixelRatio; // Also clears the canvas
		canvas.height = height * this.pixelRatio;
		ctx.scale(this.pixelRatio, this.pixelRatio);
		this.diagramLayer.canvas.width = width;
		this.diagramLayer.canvas.height = height;
		if(this.formula) {
			this.errorColumns = new Uint8Array(width);
			this.values = new Float64Array(width * COLUMN_SAMPLES * this.formula.outputs.length * 2);
		}
	}
}
