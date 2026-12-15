import { zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const {version} = JSON.parse(readFileSync('package.json','utf8'));
if (!existsSync('dist/manifest.json')) throw new Error('Zuerst npm run build ausführen.');
const files = {};
function collect(directory, prefix = '') {
  for (const entry of readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) collect(join(directory,entry.name),relative);
    else files[`zonos-comment-reader/Erweiterung/${relative}`] = [new Uint8Array(readFileSync(join(directory,entry.name))),{mtime:new Date('2026-12-15T00:00:00Z')}];
  }
}
collect('dist');
for (const name of ['INSTALLIEREN.txt','README.md','PRIVACY.md']) files[`zonos-comment-reader/${name}`] = [new Uint8Array(readFileSync(name)),{mtime:new Date('2026-12-15T00:00:00Z')}];
for (const name of ['START-HIER.html','Windows-Einrichtung.cmd']) {
  let bytes = readFileSync(join('installer', name));
  // Windows command scripts should retain CRLF even in a Linux-built release.
  if (name.endsWith('.cmd')) bytes = Buffer.from(bytes.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8');
  files[`zonos-comment-reader/${name}`] = [new Uint8Array(bytes), {mtime:new Date('2026-12-15T00:00:00Z')}];
}
mkdirSync('release',{recursive:true});
const filename = `zonos-comment-reader-v${version}.zip`;
const bytes = zipSync(files,{level:9});
writeFileSync(join('release',filename),bytes);
const checksum = createHash('sha256').update(bytes).digest('hex');
writeFileSync(join('release',`${filename}.sha256`),`${checksum}  ${filename}\n`);
console.log(`${filename}: ${bytes.length} bytes\nSHA256 ${checksum}`);
