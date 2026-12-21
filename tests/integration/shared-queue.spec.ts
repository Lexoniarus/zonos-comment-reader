import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, expect, type Page, test } from '@playwright/test';
import type { ReaderState } from '../../src/shared/contracts';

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

interface AudioClip {
  samples: number;
  sumSquares: number;
  scheduled: number;
  ended: number;
  chunks: number[][];
}
interface AudioCapture {
  clips: Record<string, AudioClip>;
  order: string[];
}

/** Observe actual WebAudio input and source completion; do not replace inference or playback. */
function observeAudio(): void {
  const capture: AudioCapture = { clips: {}, order: [] };
  (window as typeof window & { __zcrAudio: AudioCapture }).__zcrAudio = capture;
  const clip = () => {
    const label = document.getElementById('current')?.textContent ?? '';
    if (!capture.clips[label]) {
      capture.order.push(label);
      capture.clips[label] = { samples: 0, sumSquares: 0, scheduled: 0, ended: 0, chunks: [] };
    }
    return capture.clips[label];
  };
  const copy = AudioBuffer.prototype.copyToChannel;
  AudioBuffer.prototype.copyToChannel = function (
    source: Float32Array<ArrayBuffer>,
    channel: number,
    start?: number,
  ) {
    const current = clip();
    current.samples += source.length;
    for (const sample of source) current.sumSquares += sample * sample;
    current.chunks.push(Array.from(source));
    return copy.call(this, source, channel, start);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
    // The real engine also decodes speaker references in OfflineAudioContext.
    // Those are model inputs, not scheduled playback of selected comments.
    if (this.context instanceof OfflineAudioContext) return start.apply(this, args);
    const current = clip();
    current.scheduled++;
    this.addEventListener(
      'ended',
      () => {
        current.ended++;
      },
      { once: true },
    );
    return start.apply(this, args);
  };
}

async function saveAudio(page: Page, directory: string, prefix: string) {
  const capture = await page.evaluate(
    () => (window as typeof window & { __zcrAudio: AudioCapture }).__zcrAudio,
  );
  const metrics = [];
  await writeFile(
    join(directory, `${prefix}-observed.json`),
    JSON.stringify(
      {
        order: capture.order,
        clips: Object.fromEntries(
          Object.entries(capture.clips).map(([label, clip]) => [
            label,
            { samples: clip.samples, scheduled: clip.scheduled, ended: clip.ended },
          ]),
        ),
      },
      null,
      2,
    ),
  );
  for (const label of capture.order) {
    const clip = capture.clips[label];
    expect(clip.samples).toBeGreaterThan(4410);
    expect(Math.sqrt(clip.sumSquares / clip.samples)).toBeGreaterThan(0.001);
    expect(clip.scheduled).toBeGreaterThan(0);
    expect(clip.ended).toBe(clip.scheduled);
    const wav = Buffer.alloc(44 + clip.samples * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(44100, 24);
    wav.writeUInt32LE(88200, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(clip.samples * 2, 40);
    let offset = 44;
    for (const chunk of clip.chunks)
      for (const sample of chunk) {
        wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), offset);
        offset += 2;
      }
    const filename = `${prefix}-${label.replace(/[^a-z0-9]+/gi, '-')}.wav`;
    await writeFile(join(directory, filename), wav);
    metrics.push({
      label,
      samples: clip.samples,
      seconds: clip.samples / 44100,
      rms: Math.sqrt(clip.sumSquares / clip.samples),
      scheduled: clip.scheduled,
      ended: clip.ended,
      filename,
    });
  }
  return { order: capture.order, metrics };
}

test('real WebGPU: shared queue across videos, tabs and closed sources without reload', async () => {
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
      viewport: { width: 1280, height: 900 },
    },
  );
  context.setDefaultTimeout(15_000);
  const errors: string[] = [];
  const watch = (page: Page) => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  };
  context.pages().forEach(watch);
  context.on('page', watch);
  let engine: Page | undefined;
  const checkpoints: Array<{ name: string; state: ReaderState }> = [];
  let audio: Awaited<ReturnType<typeof saveAudio>> | undefined;
  let offlineAudio: Awaited<ReturnType<typeof saveAudio>> | undefined;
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
    const id = new URL(worker.url()).hostname;
    const engineUrl = `chrome-extension://${id}/engine.html`;
    // Installation opens its welcome page asynchronously. Reuse it instead of
    // racing it with a second engine; an existing profile may open none.
    await expect
      .poll(() => context.pages().some((page) => page.url() === engineUrl), { timeout: 5000 })
      .toBe(true)
      .catch(() => undefined);
    engine = context.pages().find((page) => page.url() === engineUrl);
    if (!engine) {
      engine = await context.newPage();
      await engine.goto(engineUrl);
    }
    await expect(engine).toHaveTitle('Zonos Comment Reader · Stimmen');
    await expect(
      engine.getByRole('button', { name: 'Stimmen starten', exact: true }),
    ).toBeEnabled();
    console.log('REAL ENGINE PAGE', await engine.locator('#detail').textContent());
    await engine.evaluate(observeAudio);
    adapter = await engine.evaluate(async () => {
      const gpu = (navigator as any).gpu;
      const device = await gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!device) throw new Error('No WebGPU adapter');
      const info = device.info;
      return {
        vendor: info.vendor,
        architecture: info.architecture,
        device: info.device,
        description: info.description,
        features: [...device.features],
      };
    });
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
      .poll(
        () =>
          engine!.evaluate(() =>
            Object.values(
              (window as typeof window & { __zcrAudio: AudioCapture }).__zcrAudio.clips,
            ).reduce((sum, clip) => sum + clip.samples, 0),
          ),
        { timeout: 120_000 },
      )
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
    await expect
      .poll(
        () =>
          engine!.evaluate(() =>
            Object.values(
              (window as typeof window & { __zcrAudio: AudioCapture }).__zcrAudio.clips,
            ).every((clip) => clip.ended === clip.scheduled),
          ),
        { timeout: 5000 },
      )
      .toBe(true);
    audio = await saveAudio(engine, evidence, 'real-queue');
    expect(audio.order).toEqual(['@Alice · Liesel', '@Bob · Wolfgang', '@Carla · Sakura']);
    console.log('REAL AUDIO', JSON.stringify(audio));
    await checkpoint('all-three-comments-played');
    await engine.close();
    await context.setOffline(true);
    await second
      .getByRole('button', { name: 'Kommentar von @Bob zur Warteschlange hinzufügen', exact: true })
      .click();
    await expect.poll(() => context.pages().some((page) => page.url() === engineUrl)).toBe(true);
    engine = context.pages().find((page) => page.url() === engineUrl)!;
    await expect(engine.locator('#activate')).toBeEnabled();
    await engine.evaluate(observeAudio);
    await engine.getByRole('button', { name: 'Stimmen starten' }).click();
    await expect
      .poll(
        () =>
          engine!.evaluate(() =>
            Object.values(
              (window as typeof window & { __zcrAudio: AudioCapture }).__zcrAudio.clips,
            ).reduce((sum, clip) => sum + clip.samples, 0),
          ),
        { timeout: 180_000 },
      )
      .toBeGreaterThan(4410);
    await expect(second.locator('.zcr-status')).toContainText('Warteschlange beendet.', {
      timeout: 180_000,
    });
    offlineAudio = await saveAudio(engine, evidence, 'offline-restart');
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
