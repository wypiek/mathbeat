import { songs } from './songs.mjs';
import { formatBytes, getCodeSize, prettify } from './utils.mjs';

export class Library {
	constructor() {
		this.currentRenderId = 0; // ID of the currently active library interface build
		this.filters = { sorting: 'author', size: 'all', mode: 'all', tags: [], query: '' };
		this.isMathSigns = true; // Show · instead of * and so on
		this.showAllSongs = true; // Expanding all author blocks in the library
		this.songs = songs.map((song, id) => ({ ...song, id, size: getCodeSize(song.code) }));
	}

	// Escape HTML special characters to prevent XSS attacks
	get escapeHTML() {
		const parent = document.createElement('div');
		const textNode = document.createTextNode('');
		parent.appendChild(textNode);
		const value = text => {
			textNode.nodeValue = text;
			return parent.innerHTML;
		};
		Object.defineProperty(this, 'escapeHTML', { value, configurable: true });
		return value;
	}

	// Generate the HTML for a song entry, including its details and buttons
	generateEntryHTML(entry) {
		// Generate an author block (containing an array of songs)
		if(entry.songs) {
			const { author, songs } = entry;
			const len = songs.length;
			const songsHtml = songs.map(song => this.generateEntryHTML(song)).join('');
			// Return the HTML for the author block, including the list of songs
			return `<details class="songs-block"${ this.showAllSongs ? ' open' : '' }>` +
				`<summary class="songs-header"> <b>${ author }</b>` +
				`${ len ? `<small> ${ len } song${ len > 1 ? 's' : '' }</small>` : '' }</summary>` +
				`<div class="songs">${ songsHtml }</div></details>`;
		}

		// Generate a specific song
		const {
			author, code, coverName, coverUrl, date, description, id, mode, name, size, speed, stereo, tags, url,
			wave, xEnd, xStart
		} = entry;

		// Display the name of the song, either as a link if a URL is available or as a text
		let str = url ? `<a href="${ url }" target="_blank" rel="noopener">${ name }</a>` : name;
		str += ` <span>by <b>${ author }</b></span>`;

		// Display the date, mode, wave and range of the song
		str += ` <span class="code-info">${ date ? date + ' ' : '' }${ mode }${
			mode === 'Waveform' ? '' : ' ' + wave } x = ${ prettify(`${ xStart }`) }…${
			prettify(`${ xEnd }`) } at ${ speed }/s`;

		// Add tags for the song
		const allTags = [...stereo ? ['stereo'] : [], ...tags || []];
		if(allTags.length) {
			str += ` <span class="code-tags">${
				allTags.map(tag => `<span class="tag-${ tag }">${ tag }</span>`).join('') }</span>`;
		}
		str += '</span>';

		// Add the description of the song
		if(description) {
			str += `<div class="code-description">${ description }</div>`;
		}

		// Add cover information for the song
		if(coverName) {
			str += `<div class="code-cover">cover of ${ coverUrl ?
				`<a href="${ coverUrl }" target="_blank" rel="noopener">${ coverName }</a>` :
				`"${ coverName }"` }</div>`;
		}

		// Add the button for loading the song and the text of the formula
		str += `<div class="code-buttons"><button class="code-button code-load" data-id="${ id }">` +
			`Play <small class="code-size">${ formatBytes(size) }</small></button></div>` +
			`<button class="code-text" data-id="${ id }">${
				this.escapeHTML(this.isMathSigns ? prettify(code) : code) }</button>`;

		return `<div class="entry">${ str }</div>`;
	}

	// Filtering the list of songs
	showSongs() {
		const containerElem = document.getElementById('library-songs');

		// Generating a unique ID for this click
		this.currentRenderId++;
		const renderId = this.currentRenderId;

		let filteredSongs = this.songs.slice();

		// Filter by size
		const fSize = this.filters.size;
		if(fSize !== 'all') {
			filteredSongs = filteredSongs.filter(song => {
				const { size } = song;
				return fSize === '<256' ? size <= 256 :
					fSize === '<1k' ? size > 256 && size <= 1024 :
					fSize === 'big' ? size > 1024 : true;
			});
		}

		// Filter by mode
		const fMode = this.filters.mode;
		if(fMode !== 'all') {
			filteredSongs = filteredSongs.filter(({ mode }) => mode === fMode);
		}

		// Filter by tags
		const fTags = this.filters.tags;
		if(fTags.length) {
			filteredSongs = filteredSongs.filter(({ stereo, tags }) =>
				fTags.every(tag => tag === 'stereo' ? stereo : tags?.includes(tag)));
		}

		// Filtering by search query
		const fQuery = this.filters.query;
		if(fQuery !== '') {
			filteredSongs = filteredSongs.filter(song => {
				// Convert all fields to lowercase for case-insensitive searching
				const name = (song.name || '').toLowerCase();
				const author = (song.author || '').toLowerCase();
				const description = (song.description || '').toLowerCase();

				// Check if there is a match in at least one of the fields
				return name.includes(fQuery) || author.includes(fQuery) || description.includes(fQuery);
			});
		}

		// Display the number of found songs in the counter
		const songsCount = filteredSongs.length;
		const counterElem = document.getElementById('library-counter');
		if(counterElem) {
			// Collect all unique authors from the filtered songs
			const uniqueAuthors = new Set();
			for(let i = 0; i < songsCount; ++i) {
				// If there is no author, we’ll record 'Unknown' so that it also counts as one unique block
				uniqueAuthors.add(filteredSongs[i].author || 'Unknown');
			}
			const authorsCount = uniqueAuthors.size;
			const songsText = `${ songsCount } song${ songsCount !== 1 ? 's' : '' }`;
			const authorsText = `${ authorsCount } author${ authorsCount !== 1 ? 's' : '' }`;
			counterElem.textContent = `Found: ${ songsText } by ${ authorsText }`;
			counterElem.style.display = '';
		}

		// Display/hide the "Expand all songs" checkbox
		const isSortByDate = this.filters.sorting === 'date';
		const expandElem = document.getElementById('library-expand-container');
		if(expandElem) {
			expandElem.style.display = !songsCount || isSortByDate ? 'none' : '';
			document.getElementById('library-expand-checkbox').checked = this.showAllSongs;
		}

		// Sorting
		if(isSortByDate) {
			// Sort by date: flat list without grouping by author
			filteredSongs.sort((a, b) => {
				const dateA = a.date || '';
				const dateB = b.date || '';
				if(dateA !== dateB) {
					return dateB.localeCompare(dateA); // New songs to the top
				}
				return (a.author || '').localeCompare(b.author || '');
			});
		} else {
			// Sort by author: classic behavior with <details> blocks
			filteredSongs.sort((a, b) => {
				const authA = a.author || '';
				const authB = b.author || '';
				if(authA !== authB) {
					return a.id - b.id; // Authors in the order of the list: the videos are at first
				}
				return (b.date || '').localeCompare(a.date || '');
			});

			// Group the filtered songs back into author blocks
			const groupsMap = new Map();
			for(let i = 0, len = filteredSongs.length; i < len; ++i) {
				const song = filteredSongs[i];
				const authorName = song.author || 'Unknown';
				if(!groupsMap.has(authorName)) {
					groupsMap.set(authorName, []);
				}
				groupsMap.get(authorName).push(song);
			}
			filteredSongs = [];
			groupsMap.forEach((authorSongs, authorName) =>
				filteredSongs.push({ author: authorName, songs: authorSongs }));
		}

		// Configuring Time Slicing (Chunked Rendering)
		let currentIndex = 0;
		const itemsPerChunk = 40; // Size of a single pack (optimal for 60–144 Hz screens)
		const totalItems = filteredSongs.length;

		// Function to render a single piece of data
		const renderChunk = () => {
			// Cancellation check:
			// If the currentRenderId has changed, it means the user clicked the filters again.
			// Simply return, stopping this old requestAnimationFrame loop.
			if(renderId !== this.currentRenderId) {
				return;
			}
			// If all batches have been successfully rendered and activated, stopping the loop.
			if(currentIndex >= totalItems) {
				return;
			}
			const chunkHtmlParts = [];
			const endIndex = Math.min(currentIndex + itemsPerChunk, totalItems);
			// Assemble the HTML code strictly for the current batch (e.g., elements 0 through 40)
			for(let i = currentIndex; i < endIndex; ++i) {
				chunkHtmlParts.push(this.generateEntryHTML(filteredSongs[i]));
			}
			// Inject a batch into the DOM
			containerElem.insertAdjacentHTML('beforeend', chunkHtmlParts.join(''));
			// Shift the pointer
			currentIndex = endIndex;
			// Schedule the rendering of the next batch for the next monitor animation frame
			requestAnimationFrame(renderChunk);
		};

		// Clear the container before rendering
		containerElem.innerHTML = '';
		// Launch the first batch of rendering
		requestAnimationFrame(renderChunk);
	}
}
