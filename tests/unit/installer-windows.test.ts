import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

describe.skipIf(process.platform !== 'win32')('Windows setup helper', () => {
  it('installs and updates a permanent folder without opening apps or needing administrator rights', () => {
    const root = mkdtempSync(join(tmpdir(), 'zcr-setup-'));
    const absolute = resolve(root),
      temporary = resolve(tmpdir()) + sep;
    if (!absolute.startsWith(temporary) || !absolute.split(sep).at(-1)?.startsWith('zcr-setup-'))
      throw new Error('Unexpected cleanup target');
    try {
      const source = join(root, 'Paket mit Leerzeichen & Test');
      const local = join(root, 'Benutzer mit Leerzeichen & Test');
      mkdirSync(join(source, 'Erweiterung'), { recursive: true });
      const helper = join(source, 'Windows-Einrichtung.cmd');
      cpSync('installer/Windows-Einrichtung.cmd', helper);
      writeFileSync(join(source, 'START-HIER.html'), '<title>Installationshilfe</title>');
      const manifest = join(source, 'Erweiterung', 'manifest.json');
      writeFileSync(manifest, JSON.stringify({ name: 'Zonos Comment Reader', version: '0.1.0' }));
      const run = () =>
        spawnSync('cmd.exe', ['/d', '/s', '/c', `""${helper}" --no-open"`], {
          env: { ...process.env, LOCALAPPDATA: local },
          encoding: 'utf8',
          windowsVerbatimArguments: true,
        });
      const first = run();
      expect(first.status, first.stdout + first.stderr).toBe(0);
      const installed = join(local, 'ZonosCommentReader', 'Erweiterung', 'manifest.json');
      expect(JSON.parse(readFileSync(installed, 'utf8')).version).toBe('0.1.0');
      writeFileSync(manifest, JSON.stringify({ name: 'Zonos Comment Reader', version: '0.1.1' }));
      const update = run();
      expect(update.status, update.stdout + update.stderr).toBe(0);
      expect(JSON.parse(readFileSync(installed, 'utf8')).version).toBe('0.1.1');
      expect(readFileSync(join(local, 'ZonosCommentReader', 'START-HIER.html'), 'utf8')).toContain(
        'Installationshilfe',
      );
    } finally {
      rmSync(absolute, { recursive: true, force: true });
    }
  });
});
