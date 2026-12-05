// Keep the Vite entry point in sync with the versioned source.
import { readFileSync,writeFileSync } from 'node:fs';
const source='index_v1.4.html', dest='index.html';
const expected='<!-- GENERATED from index_v1.4.html (v1.4) -->\n'+readFileSync(source,'utf8');
const gate=readFileSync('public/store_gate_v1.0.js','utf8');
if(process.argv.includes('--check')) {
  if(readFileSync('public/store_gate.js','utf8')!==gate) {console.error('store_gate.js is out of sync');process.exitCode=1;}
  if(readFileSync(dest,'utf8')!==expected) {console.error('index.html is out of sync');process.exitCode=1;}
} else {writeFileSync(dest,expected);writeFileSync('public/store_gate.js',gate);}
