import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';

/** Explicit opt-in integration check: downloads real model data (~1 GB); no server. */
test('real WebGPU: six voices from YouTube controls and offline engine restart', async () => {
  const evidence = resolve(process.env.ZCR_EVIDENCE_DIR || '../real-engine-evidence');
  await mkdir(evidence, { recursive: true });
  const extension = resolve('dist');
  const context = await chromium.launchPersistentContext(
    resolve(process.env.ZCR_REAL_PROFILE || '../real-engine-profile'),
    {
      channel: 'chromium',
      headless: true,
      executablePath: process.env.ZCR_CHROMIUM_PATH || undefined,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        '--mute-audio',
      ],
    },
  );
  const errors: string[] = [];
  const metrics: unknown[] = [];
  try {
    await context.addInitScript(() => {
      const original = AudioBuffer.prototype.copyToChannel;
      (window as any).__audioStats = { samples: 0, sum: 0 };
      AudioBuffer.prototype.copyToChannel = function (
        source: Float32Array<ArrayBuffer>,
        channel: number,
        start?: number,
      ) {
        const stats = (window as any).__audioStats;
        stats.samples += source.length;
        for (const sample of source) stats.sum += sample * sample;
        return original.call(this, source, channel, start);
      };
    });
    await context.route('https://www.youtube.com/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>YouTube integration</title><ytd-comments id="comments"><div id="header"></div><ytd-comment-view-model data-comment-id="integration"><a id="author-text" href="/@integration">@integration</a><p id="content-text">Hallo zusammen. Ich lese diesen Kommentar direkt auf YouTube vor.</p></ytd-comment-view-model></ytd-comments>',
      }),
    );
    const sw = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const id = new URL(sw.url()).hostname;
    const welcome = context.pages().find((p) => p.url() === `chrome-extension://${id}/engine.html`);
    if (welcome) await welcome.reload();
    const youtube = await context.newPage();
    await youtube.goto('https://www.youtube.com/watch?v=integration');
    await youtube
      .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
      .click();
    await expect
      .poll(() => context.pages().some((p) => p.url() === `chrome-extension://${id}/engine.html`))
      .toBe(true);
    let engine = context.pages().find((p) => p.url() === `chrome-extension://${id}/engine.html`)!;
    engine.on('pageerror', (e) => errors.push(e.message));
    engine.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await expect(engine.locator('#activate')).toBeEnabled();
    await engine.locator('#activate').click();
    let lastProgress = '';
    for (let i = 0; i < 840; i++) {
      const status = await engine.locator('#status').textContent();
      const detail = await engine.locator('#detail').textContent();
      if (detail !== lastProgress && i % 5 === 0) {
        console.log('MODEL', detail);
        lastProgress = detail || '';
      }
      if (status === 'Das hat nicht geklappt')
        throw new Error(detail || 'Engine initialization failed');
      if (
        await youtube
          .locator('.zcr-status')
          .textContent()
          .then((s) => s?.includes('Warteschlange beendet.'))
      )
        break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    await expect(youtube.locator('.zcr-status')).toContainText('Warteschlange beendet.');
    const adapter = await engine.evaluate(async () => {
      const a = await (navigator as any).gpu.requestAdapter({
        powerPreference: 'high-performance',
      });
      return { info: a?.info, features: [...a.features] };
    });
    console.log('GPU', JSON.stringify(adapter));
    for (const voice of ['liesel', 'wolfgang', 'sakura', 'imogen', 'rupert', 'wyatt']) {
      await youtube.getByRole('combobox', { name: 'Stimmenmodus' }).selectOption(voice);
      await engine.evaluate(() => {
        (window as any).__audioStats = { samples: 0, sum: 0 };
      });
      const started = Date.now();
      await youtube
        .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
        .click();
      await expect
        .poll(() => engine.evaluate(() => (window as any).__audioStats.samples), {
          timeout: 90_000,
        })
        .toBeGreaterThan(0);
      const firstAudioMs = Date.now() - started;
      await expect(youtube.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
        timeout: 120_000,
      });
      const stats = await engine.evaluate(() => (window as any).__audioStats);
      const result = {
        voice,
        samples: stats.samples,
        audioSeconds: stats.samples / 44100,
        rms: Math.sqrt(stats.sum / stats.samples),
        firstAudioMs,
        totalMs: Date.now() - started,
      };
      expect(result.samples).toBeGreaterThan(4410);
      expect(result.rms).toBeGreaterThan(0.001);
      metrics.push(result);
      console.log('VOICE', JSON.stringify(result));
    }
    await engine.close();
    await context.setOffline(true);
    await youtube
      .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
      .click();
    await expect
      .poll(() => context.pages().some((p) => p.url() === `chrome-extension://${id}/engine.html`))
      .toBe(true);
    engine = context.pages().find((p) => p.url() === `chrome-extension://${id}/engine.html`)!;
    await expect(engine.locator('#activate')).toBeEnabled();
    await engine.locator('#activate').click();
    await expect
      .poll(() => engine.evaluate(() => (window as any).__audioStats.samples), { timeout: 120_000 })
      .toBeGreaterThan(0);
    await expect(youtube.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
      timeout: 120_000,
    });
    metrics.push({
      offlineRestart: true,
      samples: await engine.evaluate(() => (window as any).__audioStats.samples),
    });
    await writeFile(
      join(evidence, 'real-engine-metrics.json'),
      JSON.stringify({ browser: context.browser()?.version(), adapter, metrics, errors }, null, 2),
    );
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
