import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';

test('downloaded ZIP contains a working local illustrated guide and loadable extension folder', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zcr-package-'));
  const absolute = resolve(directory);
  if (
    !absolute.startsWith(resolve(tmpdir()) + sep) ||
    !absolute.split(sep).at(-1)?.startsWith('zcr-package-')
  )
    throw new Error('Unexpected cleanup target');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ZCR_CHROMIUM_PATH || undefined,
  });
  try {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const files = unzipSync(readFileSync(`release/zonos-comment-reader-v${pkg.version}.zip`));
    for (const [name, bytes] of Object.entries(files)) {
      const target = resolve(directory, name);
      if (!target.startsWith(resolve(directory) + sep)) throw new Error('Unexpected ZIP path');
      await mkdir(resolve(target, '..'), { recursive: true });
      await writeFile(target, bytes);
    }
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const requests: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(pathToFileURL(join(directory, 'zonos-comment-reader', 'START-HIER.html')).href);
    await expect(page).toHaveTitle('Zonos Comment Reader · Einfach einrichten');
    const input = page.getByLabel('Diesen Erweiterungsordner auswählen');
    const extension = await input.inputValue();
    expect(readFileSync(join(extension, 'manifest.json'), 'utf8')).toContain(
      'Zonos Comment Reader',
    );
    await page.getByRole('button', { name: 'Ordnerpfad kopieren', exact: true }).click();
    await expect(page.locator('#path-feedback')).not.toBeEmpty();
    if (process.env.ZCR_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.ZCR_EVIDENCE_DIR, 'installation-desktop.png'),
        fullPage: true,
      });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByText('Kann ich ohne Entwicklermodus installieren?', { exact: true }).click();
    await expect(
      page.getByText('Die GitHub-Testversion wird als entpackte Erweiterung installiert.', {
        exact: false,
      }),
    ).toBeVisible();
    if (process.env.ZCR_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.ZCR_EVIDENCE_DIR, 'installation-narrow.png'),
        fullPage: true,
      });
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await rm(absolute, { recursive: true, force: true });
  }
});
