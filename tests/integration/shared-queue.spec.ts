import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import type { ReaderState } from '../../src/shared/contracts';
import {
  expectCompletedPlayback,
  observePlayedAudio,
  readAudioSummary,
  saveAudioEvidence,
} from './helpers/audio';
import {
  collectBrowserErrors,
  launchRealEngineContext,
  openEnginePage,
  readGpuAdapterInfo,
} from './helpers/browser';

const comments = {
  a: {
    author: 'Alice',
    text: 'Dies ist Kommentar eins aus Video A. Er bleibt in der gemeinsamen Warteschlange.',
  },
  b: {
    author: 'Bob',
    text: 'Kommentar zwei stammt aus einem anderen Tab und wird hinten angehängt.',
  },
  c: { author: 'Carla', text: 'Der dritte Kommentar kommt nach einem Video-Wechsel hinzu.' },
  d: {
    author: 'David',
    text: 'Dieses neue Video verändert die bereits ausgewählte Warteschlange nicht.',
  },
};

function fixture(video: keyof typeof comments): string {
  const { author, text } = comments[video];
  return `<!doctype html><html lang="de"><meta charset="utf-8"><title>YouTube · echtes Zonos · Video ${video}</title><style>body{font-family:Arial;padding:30px}ytd-comments,ytd-comment-view-model{display:block}ytd-comment-view-model{padding:20px}</style><h1>Video ${video}</h1><ytd-comments id="comments"><div id="header"></div><ytd-comment-view-model data-comment-id="same-id"><a id="author-text" href="/@${author}">@${author}</a><p id="content-text">${text}</p></ytd-comment-view-model></ytd-comments></html>`;
}

test('real WebGPU: shared queue across videos, tabs and closed sources without reload', async () => {
  const evidence = resolve(process.env.ZCR_EVIDENCE_DIR || '../real-engine-evidence');
  await mkdir(evidence, { recursive: true });
  const context = await launchRealEngineContext();
  const errors = collectBrowserErrors(context);
  let engine: Page | undefined;
  const checkpoints: Array<{ name: string; state: ReaderState }> = [];
  let audio: Awaited<ReturnType<typeof saveAudioEvidence>> | undefined;
  let offlineAudio: Awaited<ReturnType<typeof saveAudioEvidence>> | undefined;
  let adapter: unknown;
  let initializationMs = 0;
  try {
    await context.route('https://www.youtube.com/**', (route) => {
      const video =
        new URL(route.request().url()).searchParams.get('v')?.replace('real-', '') ?? 'a';
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: fixture(video in comments ? (video as keyof typeof comments) : 'a'),
      });
    });
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    engine = await openEnginePage(context);
    const engineUrl = engine.url();
    await engine.evaluate(observePlayedAudio);
    adapter = await readGpuAdapterInfo(engine);
    console.log('REAL GPU', JSON.stringify(adapter));
    const started = Date.now();
    await engine.getByRole('button', { name: 'Stimmen starten' }).click();
    let previous = '';
    while ((await engine.locator('#status').textContent()) !== 'Stimmen bereit') {
      const status = await engine.locator('#status').textContent();
      const detail = (await engine.locator('#detail').textContent()) ?? '';
      if (status === 'Das hat nicht geklappt') throw new Error(detail);
      if (detail !== previous) {
        console.log('REAL INIT', detail);
        previous = detail;
      }
      if (Date.now() - started > 720_000) throw new Error('Real model initialization timed out');
      await engine.waitForTimeout(1000);
    }
    initializationMs = Date.now() - started;
    console.log('REAL READY', initializationMs);
    const state = () =>
      worker.evaluate(
        async () => (await chrome.storage.session.get('readerState')).readerState as ReaderState,
      );
    const checkpoint = async (name: string) => {
      const snapshot = await state();
      checkpoints.push({ name, state: snapshot });
      console.log('REAL QUEUE', name, JSON.stringify(snapshot));
      return snapshot;
    };
    const first = await context.newPage();
    await first.goto('https://www.youtube.com/watch?v=real-a');
    await first.getByRole('combobox', { name: 'Stimmenmodus' }).selectOption('varied');
    await first
      .getByRole('button', {
        name: 'Kommentar von @Alice zur Warteschlange hinzufügen',
        exact: true,
      })
      .click();
    await expect
      .poll(async () => (await readAudioSummary(engine!)).samples, { timeout: 120_000 })
      .toBeGreaterThan(4410);
    await first.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(first.locator('.zcr-status')).toContainText('Pausiert');
    const second = await context.newPage();
    await second.goto('https://www.youtube.com/watch?v=real-b');
    await second.bringToFront();
    await second
      .getByRole('button', { name: 'Kommentar von @Bob zur Warteschlange hinzufügen', exact: true })
      .click();
    await expect
      .poll(async () => (await state()).queue.map((item) => item.videoId))
      .toEqual(['real-b']);
    await first.bringToFront();
    await first.evaluate(({ author, text }) => {
      history.pushState({}, '', '/watch?v=real-c');
      const name = document.querySelector<HTMLAnchorElement>('#author-text')!;
      name.textContent = `@${author}`;
      name.href = `/@${author}`;
      document.querySelector('#content-text')!.textContent = text;
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, comments.c);
    await first
      .getByRole('button', {
        name: 'Kommentar von @Carla zur Warteschlange hinzufügen',
        exact: true,
      })
      .click();
    await expect
      .poll(async () => (await state()).queue.map((item) => item.videoId))
      .toEqual(['real-b', 'real-c']);
    const mixed = await checkpoint('mixed-video-queue');
    expect(mixed.current?.videoId).toBe('real-a');
    expect(mixed.status).toBe('paused');
    await second.screenshot({ path: join(evidence, 'real-shared-queue.png'), fullPage: true });
    await first.goto('https://www.youtube.com/watch?v=real-d');
    await first.close();
    await second.bringToFront();
    const afterClose = await checkpoint('source-navigated-and-closed');
    expect(afterClose.current?.videoId).toBe('real-a');
    expect(afterClose.queue.map((item) => item.videoId)).toEqual(['real-b', 'real-c']);
    expect(afterClose.status).toBe('paused');
    expect(context.pages().filter((page) => page.url() === engineUrl)).toHaveLength(1);
    await second.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(second.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
      timeout: 240_000,
    });
    await expectCompletedPlayback(engine);
    audio = await saveAudioEvidence(engine, evidence, 'real-queue');
    expect(audio.order).toEqual(['@Alice · Liesel', '@Bob · Wolfgang', '@Carla · Sakura']);
    console.log('REAL AUDIO', JSON.stringify(audio));
    await checkpoint('all-three-comments-played');
    await engine.close();
    await context.setOffline(true);
    await second
      .getByRole('button', { name: 'Kommentar von @Bob zur Warteschlange hinzufügen', exact: true })
      .click();
    engine = await openEnginePage(context);
    await engine.evaluate(observePlayedAudio);
    await engine.getByRole('button', { name: 'Stimmen starten' }).click();
    await expect
      .poll(async () => (await readAudioSummary(engine!)).samples, { timeout: 180_000 })
      .toBeGreaterThan(4410);
    await expect(second.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
      timeout: 180_000,
    });
    await expectCompletedPlayback(engine);
    offlineAudio = await saveAudioEvidence(engine, evidence, 'offline-restart');
    expect(offlineAudio.order).toEqual(['@Bob · Liesel']);
    await checkpoint('offline-engine-restart');
    expect(errors).toEqual([]);
  } finally {
    await writeFile(
      join(evidence, 'real-shared-queue-metrics.json'),
      JSON.stringify(
        {
          browser: context.browser()?.version(),
          adapter,
          initializationMs,
          audio,
          offlineAudio,
          checkpoints,
          errors,
        },
        null,
        2,
      ),
    );
    if (engine && !engine.isClosed())
      await engine
        .screenshot({ path: join(evidence, 'real-engine-final.png'), fullPage: true })
        .catch(() => undefined);
    await context.close();
  }
});
