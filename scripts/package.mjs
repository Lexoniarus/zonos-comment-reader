import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';
import { verifyBuild } from './verify-build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ZIP_DATE = new Date('2026-12-15T00:00:00Z');

/** Create a deterministic, verified installation archive. @param {string} root */
export function createRelease(root = ROOT) {
  verifyBuild(root);
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  /** @type {import('fflate').Zippable} */
  const files = {};
  /** @param {string} name @param {Uint8Array} bytes */
  function add(name, bytes) {
    files[`zonos-comment-reader/${name}`] = [bytes, { mtime: ZIP_DATE }];
  }
  /** @param {string} directory @param {string} prefix */
  function collect(directory, prefix = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) collect(join(directory, entry.name), relative);
      else
        add(`Erweiterung/${relative}`, new Uint8Array(readFileSync(join(directory, entry.name))));
    }
  }
  collect(join(root, 'dist'));
  for (const name of ['INSTALLIEREN.txt', 'README.md', 'PRIVACY.md'])
    add(name, new Uint8Array(readFileSync(join(root, name))));
  for (const name of ['START-HIER.html', 'Windows-Einrichtung.cmd']) {
    let bytes = readFileSync(join(root, 'installer', name));
    // Keep command scripts usable when the archive is built on Linux.
    if (name.endsWith('.cmd'))
      bytes = Buffer.from(bytes.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8');
    add(name, new Uint8Array(bytes));
  }
  const output = join(root, 'release');
  const filename = `zonos-comment-reader-v${version}.zip`;
  const bytes = zipSync(files, { level: 9 });
  const checksum = createHash('sha256').update(bytes).digest('hex');
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, filename), bytes);
  writeFileSync(join(output, `${filename}.sha256`), `${checksum}  ${filename}\n`);
  return { filename, size: bytes.length, checksum };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { filename, size, checksum } = createRelease();
  console.log(`${filename}: ${size} bytes\nSHA256 ${checksum}`);
}
