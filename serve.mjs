// A simple local server for the development: npm start, then open http://localhost:8080
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const port = process.env.PORT || 8080;
const root = import.meta.dirname;
const types = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
	'.png': 'image/png' };

createServer(async (request, response) => {
	const { pathname } = new URL(request.url, 'http://localhost');
	const path = join(root, normalize(pathname === '/' ? '/index.html' : pathname));
	try {
		const data = await readFile(path);
		response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/plain' });
		response.end(data);
	} catch{
		response.writeHead(404).end('Not found');
	}
}).listen(port, 'localhost', () => console.log(`Mathbeat composer: http://localhost:${ port }`));
