import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const manifest = JSON.parse(readFileSync('dist/manifest.json','utf8'));
for (const file of [manifest.background.service_worker, 'engine.html','content.js','vendor/zonos/engine.js']) if (!existsSync(join('dist', file))) throw new Error(`Missing release file: ${file}`);
const provenance = JSON.parse(readFileSync('dist/vendor/zonos/provenance.json','utf8'));
for (const [file, expected] of Object.entries(provenance.files)) {
  const actual = createHash('sha256').update(readFileSync(join('dist/vendor/zonos',file))).digest('hex');
  if (actual !== expected) throw new Error(`Vendored engine checksum mismatch: ${file}`);
}
function files(dir) { return readdirSync(dir,{withFileTypes:true}).flatMap(e => e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]); }
for (const file of files('dist').filter(f => /\.(js|html)$/.test(f))) {
  const text = readFileSync(file,'utf8');
  if (/(?:import\s*\(|from\s*)["']https?:\/\//.test(text) || /<script[^>]+src=["']https?:/i.test(text)) throw new Error(`Remote executable: ${file}`);
}
console.log('Extension package verified: local executable code, required assets present.');
