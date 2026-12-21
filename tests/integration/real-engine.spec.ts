import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import configuration from '../../config/zonos.json' with { type: 'json' };
import {
  expectCompletedPlayback,
  observePlayedAudio,
  readAudioSummary,
  resetAudioCapture,
} from './helpers/audio';
import {
  collectBrowserErrors,
  launchRealEngineContext,
  openEnginePage,
  readGpuAdapterInfo,
} from './helpers/browser';

/** Explicit opt-in integration check: uses real model data (~1 GB); no server. */
test('real WebGPU: six voices from YouTube controls and offline engine restart', async () => {
  const evidence = resolve(process.env.ZCR_EVIDENCE_DIR || '../real-engine-evidence');
  await mkdir(evidence, { recursive: true });
  const context = await launchRealEngineContext();
  const errors = collectBrowserErrors(context);
  const metrics: unknown[] = [];
  try {
    await context.route('https://www.youtube.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><meta charset="utf-8"><title>YouTube integration</title><ytd-comments id="comments"><div id="header"></div><ytd-comment-view-model data-comment-id="integration"><a id="author-text" href="/@integration">@integration</a><p id="content-text">Hallo zusammen. Ich lese diesen Kommentar direkt auf YouTube vor.</p></ytd-comment-view-model></ytd-comments>',
      }),
    );
    let engine = await openEnginePage(context);
    await engine.evaluate(observePlayedAudio);
    const youtube = await context.newPage();
    await youtube.goto('https://www.youtube.com/watch?v=integration');
    await youtube
      .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
      .click();
    await expect(engine.locator('#queue')).toContainText('1 weitere Kommentare');
    await engine.getByRole('button', { name: 'Stimmen starten', exact: true }).click();
    let previous = '';
    const initializationStarted = Date.now();
    while (
      !(await youtube.locator('.zcr-status').textContent())?.includes('Warteschlange beendet.')
    ) {
      const status = await engine.locator('#status').textContent();
      const detail = (await engine.locator('#detail').textContent()) ?? '';
      if (status === 'Das hat nicht geklappt') throw new Error(detail);
      if (detail !== previous) {
        console.log('MODEL', detail);
        previous = detail;
      }
      if (Date.now() - initializationStarted > 840_000)
        throw new Error('Real engine warmup timed out');
      await engine.waitForTimeout(1000);
    }
    await expectCompletedPlayback(engine);
    const adapter = await readGpuAdapterInfo(engine);
    console.log('GPU', JSON.stringify(adapter));
    for (const voice of Object.keys(configuration.voices)) {
      await youtube.getByRole('combobox', { name: 'Stimmenmodus' }).selectOption(voice);
      await resetAudioCapture(engine);
      const started = Date.now();
      await youtube
        .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
        .click();
      await expect
        .poll(async () => (await readAudioSummary(engine)).samples, { timeout: 90_000 })
        .toBeGreaterThan(4410);
      const firstAudioMs = Date.now() - started;
      await expect(youtube.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
        timeout: 120_000,
      });
      const summary = await expectCompletedPlayback(engine);
      expect(summary.metrics).toHaveLength(1);
      const clip = summary.metrics[0];
      const result = {
        voice,
        samples: clip.samples,
        audioSeconds: clip.seconds,
        rms: clip.rms,
        scheduled: clip.scheduled,
        ended: clip.ended,
        firstAudioMs,
        totalMs: Date.now() - started,
      };
      metrics.push(result);
      console.log('VOICE', JSON.stringify(result));
    }
    await engine.close();
    await context.setOffline(true);
    await youtube
      .getByRole('button', { name: 'Kommentar von @integration vorlesen', exact: true })
      .click();
    engine = await openEnginePage(context);
    await engine.evaluate(observePlayedAudio);
    await engine.getByRole('button', { name: 'Stimmen starten', exact: true }).click();
    await expect
      .poll(async () => (await readAudioSummary(engine)).samples, { timeout: 120_000 })
      .toBeGreaterThan(4410);
    await expect(youtube.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
      timeout: 120_000,
    });
    const offline = await expectCompletedPlayback(engine);
    metrics.push({ offlineRestart: true, samples: offline.samples });
    await writeFile(
      join(evidence, 'real-engine-metrics.json'),
      JSON.stringify({ browser: context.browser()?.version(), adapter, metrics, errors }, null, 2),
    );
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
