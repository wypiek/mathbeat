# Mathbeat composer

A player for math functions you can hear. Write `y = f(x)`, and a ball rolls along the graph: the higher the ball, the higher the sound.

![Mathbeat composer](screenshot.png)

It is a remake of the [Dollchan bytebeat composer](https://github.com/SthephanShinkufag/bytebeat-composer) by SthephanShi with the same look and controls, but for math notation instead of code. The idea and the notation come from the videos [“Math functions you can hear”](https://www.youtube.com/@Sound-Factory-x8t) by Sound Factory.

## How to write formulas

```
y = piecewise(v < 0.8, M(j)/7.79, 0/0)
v = mod(2 · x, 1)
j = floor(2 · x)
M(i) = [0, 4, 7, 12][mod(i, 4)]
```

* `y` is what you hear, `x` is the position of the ball. The order of lines doesn't matter.
* `0/0` or any other missing value is silence.
* Functions: `M(i) = …`, they can call themselves.
* Conditions: `a < b` is 1 or 0. There are also `> ≤ ≥ = ≠` and chains like `0 < x < 5`.
* Choice: `piecewise(condition, value, condition, value, …, otherwise)` or `{x < 0: −x, x}`.
* Lists: `m = [60, 64, 67]`, `m[0]` is the first item.
* Sums and products: `sum(n, 1, 8, sin(n · x)/n)`, `prod(…)`.
* Chords: write `y1 = …`, `y2 = …` up to `y16` instead of `y`.
* Stereo: `y = [left, right]`. Volume: `vol = …`, `vol1 = …`.
* `2x`, `|x|`, `√x`, `x²`, `n!`, `π`, `⌊x⌋` are understood too, as well as `*`, `-`, `<=`, `^` and `sqrt(x)`.
* Comments begin with `//` or `#`.

All functions are listed in the "Info" tab of the player.

## Playback modes

| Mode | What is y | |
| --- | --- | --- |
| Pitch | height of the sound, like in the videos | frequency is `f0 · e^(0.45 · y)`, a semitone is `1/7.79`, `f0` is 220 Hz unless you write `f0 = …` |
| Notes | number of a note in MIDI | 60 is the middle C |
| Hertz | frequency | |
| Waveform | the sound wave itself from −1 to 1 | like Floatbeat |

## How to run

The site consists of static files, and the `build` folder is already in the repository. So it can be put on any hosting as is, for example on GitHub Pages: open Settings → Pages, select "Deploy from a branch", then the branch and the `/ (root)` folder.

To change something, install [Node.js](https://nodejs.org/) 20.11 or newer:

```
npm install
npm start       # build and open the server at http://localhost:8080
npm test        # tests of formulas and of all songs in the library
npm run lint
npm run build   # update the build folder
```

| File | |
| --- | --- |
| `src/formula.mjs` | understands formulas and turns them into fast functions |
| `src/synth.mjs` | turns values into the sound |
| `src/audio-processor.mjs` | audio worker: playback, cache, export to WAV |
| `src/scope.mjs` | draws the graph |
| `src/songs.mjs` | library of songs, add yours there |
| `src/index.mjs`, `src/ui.mjs`, `src/editor.mjs`, `src/library.mjs` | the page |

## License

MIT, see [LICENSE](LICENSE). Libraries included in the build: [LICENSE-THIRD-PARTY](LICENSE-THIRD-PARTY).
