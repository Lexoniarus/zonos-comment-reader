import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import configuration from '../config/zonos.json' with { type: 'json' };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} directory @returns {string[]} */
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}

/** Reject an old build before it can be labelled as a new release. @param {string} expected @param {string} actual */
export function verifyVersion(expected, actual) {
  if (actual !== expected) {
    throw new Error(
      `Stale build: manifest version ${actual} differs from package version ${expected}. Run npm run build.`,
    );
  }
}

/** Verify the exact directory that packaging will consume. @param {string} root */
export function verifyBuild(root = ROOT) {
  const directory = join(root, 'dist');
  if (!existsSync(join(directory, 'manifest.json')))
    throw new Error('Zuerst npm run build ausführen.');
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  verifyVersion(version, manifest.version);
  for (const file of [
    manifest.background.service_worker,
    'engine.html',
    'content.js',
    'vendor/zonos/engine.js',
  ]) {
    if (!existsSync(join(directory, file))) throw new Error(`Missing release file: ${file}`);
  }
  const engineDirectory = join(directory, 'vendor/zonos');
  const provenance = JSON.parse(readFileSync(join(engineDirectory, 'provenance.json'), 'utf8'));
  if (
    provenance.commit !== configuration.engineCommit ||
    provenance.modelsRevision !== configuration.modelsRevision
  ) {
    throw new Error('Vendored engine configuration differs from the reviewed configuration.');
  }
  const configurationHash = createHash('sha256')
    .update(readFileSync(join(root, 'config/zonos.json')))
    .digest('hex');
  if (provenance.configurationSHA256 !== configurationHash)
    throw new Error('Vendored engine configuration checksum mismatch.');
  for (const file of ['engine.js', 'worker.js', 'codec-worker.js']) {
    if (typeof provenance.files[file] !== 'string')
      throw new Error(`Missing engine checksum: ${file}`);
  }
  for (const [file, expected] of Object.entries(provenance.files)) {
    const actual = createHash('sha256')
      .update(readFileSync(join(engineDirectory, file)))
      .digest('hex');
    if (actual !== expected) throw new Error(`Vendored engine checksum mismatch: ${file}`);
  }
  for (const file of files(directory).filter((file) => /\.(js|html)$/.test(file))) {
    const text = readFileSync(file, 'utf8');
    if (
      /(?:import\s*\(|from\s*)["']https?:\/\//.test(text) ||
      /<script[^>]+src=["']https?:/i.test(text)
    ) {
      throw new Error(`Remote executable: ${file}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  verifyBuild();
  console.log(
    'Extension package verified: matching version, local executable code, required assets and engine checksums.',
  );
}
