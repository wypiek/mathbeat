export function formatBytes(bytes) {
	if(bytes < 1E4) {
		return bytes + 'B';
	}
	const i = parseInt(Math.floor(Math.log(bytes) / Math.log(1024)), 10);
	return (i ? (bytes / (1024 ** i)).toFixed(2) : bytes) + ['B', 'KB', 'MB', 'GB', 'TB'][i];
}

export const getCodeSize = code => new Blob([code]).size;

// Read a number from the text field. Constants are allowed for convenience: 2pi, −8, 1/3
export function parseNumber(text) {
	const str = `${ text }`.trim().replace(/[−–—]/g, '-').replace(/,/g, '.').replace(/^([+-]?)(?:pi|π)/i, '$11pi');
	const match = /^([+-]?[\d.]+(?:e[+-]?\d+)?)\s*[*·]?\s*(pi|π)?\s*(?:\/\s*([\d.]+))?$/i.exec(str);
	const value = match ? match[1] * (match[2] ? Math.PI : 1) / (match[3] || 1) : NaN;
	return isFinite(value) ? value : NaN;
}

// Round to 6 significant digits after the point and remove trailing zeros
export const formatNumber = value => `${ +value.toFixed(6) }`;

// Operators, which are shown as in textbooks. The text itself remains unchanged
export const operatorSigns = { '*': '·', '-': '−', '<=': '≤', '>=': '≥', '!=': '≠' };
export const operatorsRegExp = /<=|>=|!=|[*-]/g;

export function prettify(code) {
	return code.split('\n').map(line => {
		const idx = line.search(/#|\/\//);
		return (idx < 0 ? line : line.slice(0, idx)).replace(operatorsRegExp, op => operatorSigns[op]) +
			(idx < 0 ? '' : line.slice(idx));
	}).join('\n');
}
