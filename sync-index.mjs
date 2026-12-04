// Keep the Vite entry point in sync with the versioned source.
import { readFileSync,writeFileSync } from 'node:fs';
const source='index_v1.0.html', dest='index.html';
const expected='<!-- GENERATED from index_v1.0.html (v1.0) -->\n'+readFileSync(source,'utf8');
if(process.argv.includes('--check')) {
  if(readFileSync(dest,'utf8')!==expected) {console.error('index.html is out of sync');process.exitCode=1;}
} else writeFileSync(dest,expected);
