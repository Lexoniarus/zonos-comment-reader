import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import configuration from '../../config/zonos.json';
import { createRelease } from '../../scripts/package.mjs';
import { verifyBuild } from '../../scripts/verify-build.mjs';
import { MODELS_REVISION, MODELS_URL } from '../../src/engine/zonos-engine';
import { isVoiceMode, VOICE_IDS, VOICES } from '../../src/shared/voices';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'zcr-package-'));
  roots.push(root);
  const engineDirectory = join(root, 'dist/vendor/zonos');
  mkdirSync(engineDirectory, { recursive: true });
  mkdirSync(join(root, 'installer'));
  mkdirSync(join(root, 'config'));
  const configBytes = readFileSync(new URL('../../config/zonos.json', import.meta.url));
  writeFileSync(join(root, 'config/zonos.json'), configBytes);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '0.1.1' }));
  writeFileSync(
    join(root, 'dist/manifest.json'),
    JSON.stringify({ version: '0.1.1', background: { service_worker: 'background.js' } }),
  );
  for (const name of ['engine.html', 'background.js', 'content.js'])
    writeFileSync(join(root, 'dist', name), '');
  const files: Record<string, string> = {};
  for (const name of ['engine.js', 'worker.js', 'codec-worker.js']) {
    writeFileSync(join(engineDirectory, name), '// reviewed runtime');
    files[name] = createHash('sha256').update('// reviewed runtime').digest('hex');
  }
  writeFileSync(
    join(engineDirectory, 'provenance.json'),
    JSON.stringify({
      commit: configuration.engineCommit,
      modelsRevision: configuration.modelsRevision,
      configurationSHA256: createHash('sha256').update(configBytes).digest('hex'),
      files,
    }),
  );
  for (const name of ['INSTALLIEREN.txt', 'README.md', 'PRIVACY.md'])
    writeFileSync(join(root, name), name);
  writeFileSync(join(root, 'installer/START-HIER.html'), '<!doctype html>');
  writeFileSync(join(root, 'installer/Windows-Einrichtung.cmd'), '@echo off\necho Hallo\n');
  return root;
}

describe('shared model and voice configuration', () => {
  it('uses the same six ordered presets for selection and the pinned model adapter', () => {
    expect(VOICE_IDS).toEqual(Object.keys(configuration.voices));
    expect(VOICES).toHaveLength(6);
    expect(VOICES.map(({ speakerId }) => speakerId)).toEqual(
      Object.values(configuration.voices).map(({ speakerId }) => speakerId),
    );
    expect(MODELS_REVISION).toBe(configuration.modelsRevision);
    expect(MODELS_URL).toBe(
      `https://huggingface.co/${configuration.modelsRepository}/resolve/${configuration.modelsRevision}/web/`,
    );
    expect(VOICE_IDS.every(isVoiceMode)).toBe(true);
    expect(isVoiceMode('varied')).toBe(true);
    expect(isVoiceMode('unknown')).toBe(false);
    expect(isVoiceMode(null)).toBe(false);
  });
});

describe('release verification', () => {
  it('refuses to publish a stale built manifest under the current package version', () => {
    const root = fixture();
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '0.2.0' }));
    expect(() => createRelease(root)).toThrow('Stale build');
    expect(existsSync(join(root, 'release'))).toBe(false);
  });

  it('checks runtime integrity again when packaging an existing build', () => {
    const root = fixture();
    writeFileSync(join(root, 'dist/vendor/zonos/worker.js'), '// stale or modified engine');
    expect(() => createRelease(root)).toThrow('Vendored engine checksum mismatch');
    expect(existsSync(join(root, 'release'))).toBe(false);
  });

  it('rejects a build whose voices differ from the engine configuration', () => {
    const root = fixture();
    writeFileSync(
      join(root, 'config/zonos.json'),
      JSON.stringify({ ...configuration, voices: {} }),
    );
    expect(() => verifyBuild(root)).toThrow('configuration checksum mismatch');
  });

  it('creates a deterministic verified archive with Windows line endings', () => {
    const root = fixture();
    const first = createRelease(root);
    expect(createRelease(root)).toEqual(first);
    const entries = unzipSync(readFileSync(join(root, 'release', first.filename)));
    expect(entries['zonos-comment-reader/Erweiterung/manifest.json']).toBeDefined();
    expect(new TextDecoder().decode(entries['zonos-comment-reader/Windows-Einrichtung.cmd'])).toBe(
      '@echo off\r\necho Hallo\r\n',
    );
    expect(readFileSync(join(root, 'release', `${first.filename}.sha256`), 'utf8')).toBe(
      `${first.checksum}  ${first.filename}\n`,
    );
  });
});
