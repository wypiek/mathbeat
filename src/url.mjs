import { deflateRaw, inflateRaw } from 'pako';

// Format of the link: #1 + base64url(deflate(["mode", "wave", speed, xStart, xEnd] + line break + formula))

export function getSongFromUrl(hash) {
	if(!hash.startsWith('#1')) {
		if(hash.length > 1) {
			console.error('Couldn\'t load data from url: unrecognized url data');
		}
		return null;
	}
	try {
		const binary = atob(hash.slice(2).replaceAll('-', '+').replaceAll('_', '/'));
		const text = inflateRaw(Uint8Array.from(binary, ch => ch.charCodeAt()), { to: 'string' });
		const idx = text.indexOf('\n');
		const [mode, wave, speed, xStart, xEnd] = JSON.parse(text.slice(0, idx));
		return { code: text.slice(idx + 1), mode, speed, wave, xEnd, xStart };
	} catch(err) {
		console.error(`Couldn't load data from url: ${ err }`);
		return null;
	}
}

export function getUrlFromSong({ code, mode, speed, wave, xEnd, xStart }) {
	const data = deflateRaw(JSON.stringify([mode, wave, speed, xStart, xEnd]) + '\n' + code);
	let binary = '';
	for(let i = 0, len = data.length; i < len; ++i) {
		binary += String.fromCharCode(data[i]);
	}
	return '#1' + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
