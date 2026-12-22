import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page, test } from '@playwright/test';
import type { ReaderState } from '../../src/shared/contracts';

const fakeEngine = `export function createEngine() { return { engine: { async init(progress) { progress({loaded:1,total:1}); }, onFatal() {} }, async localFetch(path, options) { const body=JSON.parse(options.body); const count=44100*10; const pcm=new Float32Array(count); for(let i=0;i<count;i++) pcm[i]=0.1*Math.sin(i*0.07); return new Response(pcm.buffer, {headers:{'x-audio-sample-rate':'44100'}}); }, dispose() {} }; }`;
const fixture = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>YouTube · Kommentar-Test</title><style>body{font-family:Arial;background:#fafafa;color:#161616;margin:0;padding:32px;max-width:1000px}ytd-comments,ytd-comment-view-model{display:block}ytd-comment-view-model{padding:18px;border-bottom:1px solid #ddd}#author-text{font-weight:bold;color:#444}#content-text{font-size:15px;line-height:1.6}header{font-size:25px;margin-bottom:32px}</style></head><body><header>YouTube · Kommentare</header><ytd-comments id="comments"><ytd-comments-header-renderer id="header"></ytd-comments-header-renderer>${Array.from({ length: 12 }, (_, i) => `<ytd-comment-view-model data-comment-id="c${i}"><a id="author-text" href="/@person${i % 7}">@person${i % 7}</a><p id="published-time-text"><a href="/watch?v=test-video&lc=c${i}">vor einer Stunde</a></p><div id="content-text">${i === 0 ? 'Eine schöne Idee. Diese Stimmen machen Kommentare lebendig.' : `Das ist Kommentar ${i + 1}. Vielen Dank für das Video!`}</div></ytd-comment-view-model>`).join('')}</ytd-comments></body></html>`;

let ctx: BrowserContext, page: Page, directory: string, extensionId: string;
let applicationErrors: string[];
test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zcr-e2e-'));
  const extension = join(directory, 'extension');
  await cp(resolve('dist'), extension, { recursive: true });
  // Only this disposable test copy receives a deterministic fake model. The release is unchanged.
  await writeFile(join(extension, 'vendor/zonos/engine.js'), fakeEngine);
  ctx = await chromium.launchPersistentContext(join(directory, 'profile'), {
    channel: 'chromium',
    headless: true,
    executablePath: process.env.ZCR_CHROMIUM_PATH || undefined,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--mute-audio',
    ],
    viewport: { width: 1280, height: 900 },
  });
  applicationErrors = [];
  const watch = (surface: Page) => {
    surface.on('pageerror', (error) => applicationErrors.push(error.message));
    surface.on('console', (message) => {
      if (message.type() === 'error') applicationErrors.push(message.text());
    });
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  if (process.env.ZCR_DEBUG) {
    sw.on('console', (m) => console.log('SW', m.text()));
    await sw.evaluate(() =>
      chrome.runtime.onMessage.addListener((m, s) => {
        console.log('MESSAGE', m.type, m.command?.type, m.state?.status, s.url);
      }),
    );
  }
  extensionId = new URL(sw.url()).hostname;
  await ctx.addInitScript(() => {
    if (!('gpu' in navigator))
      Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true });
  });
  await expect
    .poll(() =>
      ctx.pages().some((p) => p.url() === `chrome-extension://${extensionId}/engine.html`),
    )
    .toBe(true);
  const welcome = ctx
    .pages()
    .find((p) => p.url() === `chrome-extension://${extensionId}/engine.html`)!;
  await expect(welcome.locator('#activate')).toBeEnabled();
  await ctx.route('https://www.youtube.com/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: fixture }),
  );
  page = await ctx.newPage();
  await page.goto('https://www.youtube.com/watch?v=test-video');
});
test.afterEach(async () => {
  try {
    expect(applicationErrors).toEqual([]);
  } finally {
    await ctx?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

test('real extension content → background → engine, playback and navigation', async () => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(page.getByRole('region', { name: 'Zonos Kommentar-Vorleser' })).toBeVisible();
  const toolbar = page.getByRole('region', { name: 'Zonos Kommentar-Vorleser' });
  await expect(toolbar).toHaveCSS('background-color', 'rgb(247, 248, 250)');
  await page.evaluate(() => {
    document.documentElement.setAttribute('dark', '');
  });
  await expect(toolbar).toHaveCSS('background-color', 'rgb(34, 36, 41)');
  await page.evaluate(() => {
    document.documentElement.removeAttribute('dark');
  });
  await expect(
    page.getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true }),
  ).toHaveCount(2);
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect
    .poll(() =>
      ctx.pages().some((p) => p.url() === `chrome-extension://${extensionId}/engine.html`),
    )
    .toBe(true);
  const engine = ctx
    .pages()
    .find((p) => p.url() === `chrome-extension://${extensionId}/engine.html`)!;
  await engine.waitForLoadState();
  engine.on('pageerror', (e) => errors.push(e.message));
  await expect(engine.getByRole('button', { name: 'Stimmen starten' })).toBeVisible();
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(page.locator('.zcr-current')).toContainText('@person0');
  await expect(page.locator('.zcr-current')).toContainText('Liesel');
  await expect(page.locator('.zcr-setup')).toBeHidden();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Pausiert');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Wird vorgelesen');
  await page.getByRole('button', { name: 'Stoppen', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Gestoppt');
  await page.getByRole('combobox', { name: 'Stimmenmodus' }).selectOption('sakura');
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect(page.locator('.zcr-current')).toContainText('Sakura');
  await page.evaluate(() => {
    history.pushState({}, '', '/watch?v=second-video');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await expect(engine.locator('#current')).toContainText('@person0');
  expect(errors).toEqual([]);
});

test('first ten loaded comments, deduplication, closed engine recovery and keyboard UI', async () => {
  await page.getByRole('button', { name: '10 geladene Kommentare' }).click();
  await expect
    .poll(() =>
      ctx
        .pages()
        .find((p) => p.url().includes('/engine.html'))
        ?.url(),
    )
    .toBeTruthy();
  const engine = ctx.pages().find((p) => p.url().includes('/engine.html'))!;
  await expect(engine.locator('#queue')).toContainText('10 weitere Kommentare');
  await expect(
    page.getByRole('button', { name: 'Dieser Kommentar ist bereits in der Warteschlange' }),
  ).toHaveCount(10);
  await engine.close();
  await expect(page.locator('.zcr-status')).toContainText('Stimmen-Tab geschlossen');
  await expect(
    page.getByRole('button', { name: 'Dieser Kommentar ist bereits in der Warteschlange' }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Kommentar von @person1 vorlesen', exact: true })
    .first()
    .click();
  await expect
    .poll(() => ctx.pages().filter((p) => p.url().includes('/engine.html')).length)
    .toBe(1);
});

test('ten-comment batches append across tabs and video navigation without interrupting playback', async () => {
  const engine = ctx.pages().find((candidate) => candidate.url().endsWith('/engine.html'))!;
  const worker = ctx.serviceWorkers()[0]!;
  const readState = () =>
    worker.evaluate(
      async () => (await chrome.storage.session.get('readerState')).readerState as ReaderState,
    );
  const queueKeys = async () =>
    (await readState()).queue.map((comment) => `${comment.videoId}:${comment.id}`);
  const batchKeys = (videoId: string) =>
    Array.from({ length: 10 }, (_, index) => `${videoId}:c${index}`);
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect(page.locator('.zcr-status')).toContainText('Wird vorgelesen');
  await page
    .getByRole('button', {
      name: 'Kommentar von @person1 zur Warteschlange hinzufügen',
      exact: true,
    })
    .first()
    .click();
  await expect.poll(queueKeys).toEqual(['test-video:c1']);
  const before = await readState();
  const second = await ctx.newPage();
  await second.goto('https://www.youtube.com/watch?v=other-video');
  const batch = second.getByRole('button', { name: '10 geladene Kommentare', exact: true });
  await batch.click();
  const expectedQueue = ['test-video:c1', ...batchKeys('other-video')];
  await expect.poll(queueKeys).toEqual(expectedQueue);
  expect(await readState()).toMatchObject({
    status: 'playing',
    current: before.current,
    currentVoice: before.currentVoice,
  });
  await expect(page.locator('.zcr-status')).toContainText('11 in der Warteschlange');
  await second.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Pausiert');
  const revision = (await readState()).revision;
  await batch.click();
  await expect.poll(async () => (await readState()).revision).toBeGreaterThan(revision);
  expect(await queueKeys()).toEqual(expectedQueue);
  await second.evaluate(() => {
    history.pushState({}, '', '/watch?v=third-video');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await expect(
    second.getByRole('button', { name: 'Dieser Kommentar ist bereits in der Warteschlange' }),
  ).toHaveCount(0);
  await batch.click();
  await expect.poll(queueKeys).toEqual([...expectedQueue, ...batchKeys('third-video')]);
  expect(await readState()).toMatchObject({ status: 'paused', current: before.current });
  await page.close();
  await expect(engine.locator('#queue')).toContainText('21 weitere Kommentare');
  await second.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect
    .poll(async () => (await readState()).current)
    .toMatchObject({
      videoId: 'test-video',
      id: 'c1',
    });
  await expect.poll(queueKeys).toEqual([...batchKeys('other-video'), ...batchKeys('third-video')]);
});

test('engine screen renders without a model download, including narrow viewport', async () => {
  let engine = ctx.pages().find((p) => p.url() === `chrome-extension://${extensionId}/engine.html`);
  if (!engine) {
    engine = await ctx.newPage();
    await engine.goto(`chrome-extension://${extensionId}/engine.html`);
  }
  await expect(engine).toHaveTitle('Zonos Comment Reader · Stimmen');
  await expect(engine.getByRole('heading', { level: 1 })).toContainText('Sechs Stimmen.');
  await expect(engine.locator('#voices span')).toHaveCount(6);
  await engine.screenshot({
    path: join(process.env.ZCR_EVIDENCE_DIR || directory, 'engine-desktop.png'),
    fullPage: true,
  });
  await page.screenshot({
    path: join(process.env.ZCR_EVIDENCE_DIR || directory, 'youtube-desktop.png'),
    fullPage: false,
  });
  await engine.setViewportSize({ width: 390, height: 844 });
  expect(await engine.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );
  await engine.screenshot({
    path: join(process.env.ZCR_EVIDENCE_DIR || directory, 'engine-narrow.png'),
    fullPage: true,
  });
});

test('first-run Einrichten focuses the welcome page and offers return to YouTube after activation', async () => {
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  const setup = page.getByRole('button', { name: 'Einrichten', exact: true });
  await expect(setup).toBeEnabled();
  await setup.click();
  const engine = ctx
    .pages()
    .find((p) => p.url() === `chrome-extension://${extensionId}/engine.html`)!;
  await expect(engine.locator('#activate')).toBeEnabled();
  await expect(engine.getByLabel('Einrichtung')).toContainText('Stimmen laden');
  await engine.locator('#activate').click();
  await expect(
    engine.getByRole('button', { name: 'Zurück zu YouTube', exact: true }),
  ).toBeVisible();
  await engine.getByRole('button', { name: 'Zurück zu YouTube', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Wird vorgelesen');
});

test('pause → stop → new speech resumes, and leaving YouTube keeps it playing', async () => {
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect.poll(() => ctx.pages().some((p) => p.url().includes('/engine.html'))).toBe(true);
  const engine = ctx.pages().find((p) => p.url().includes('/engine.html'))!;
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(page.locator('.zcr-current')).toContainText('Liesel');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Pausiert');
  await page.getByRole('button', { name: 'Stoppen', exact: true }).click();
  await page
    .getByRole('button', { name: 'Kommentar von @person1 vorlesen', exact: true })
    .first()
    .click();
  await expect(page.locator('.zcr-current')).toContainText('Wolfgang');
  await expect(engine.locator('#status')).toHaveText('Wird vorgelesen');
  await page.route('https://example.com/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>Another site</title>' }),
  );
  await page.goto('https://example.com/');
  await expect(engine.locator('#status')).toHaveText('Wird vorgelesen');
  await expect(engine.locator('#current')).toContainText('@person1');
});

test('same-video tabs share controls and a duplicate engine cannot steal playback', async () => {
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect.poll(() => ctx.pages().some((p) => p.url().includes('/engine.html'))).toBe(true);
  const engine = ctx.pages().find((p) => p.url().includes('/engine.html'))!;
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(page.locator('.zcr-status')).toContainText('Wird vorgelesen');
  const second = await ctx.newPage();
  await second.goto('https://www.youtube.com/watch?v=test-video');
  await expect(second.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await second.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.zcr-status')).toContainText('Pausiert');
  const duplicate = await ctx.newPage();
  await duplicate.goto(`chrome-extension://${extensionId}/engine.html`);
  await expect(duplicate.locator('#detail')).toContainText('Ein Stimmen-Tab ist bereits geöffnet');
  await page.getByRole('button', { name: 'Stoppen', exact: true }).click();
  await expect(engine.locator('#current')).toBeEmpty();
});

test('engine started before any comment accepts videos and new tabs without reload', async () => {
  const engine = ctx.pages().find((p) => p.url().endsWith('/engine.html'))!;
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(engine.locator('#status')).toHaveText('Stimmen bereit');
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect(page.locator('.zcr-current')).toContainText('@person0');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const second = await ctx.newPage();
  await second.goto('https://www.youtube.com/watch?v=other-video');
  await expect(second.locator('.zcr-status')).toContainText('Pausiert');
  await second
    .getByRole('button', {
      name: 'Kommentar von @person0 zur Warteschlange hinzufügen',
      exact: true,
    })
    .first()
    .click();
  await expect(second.locator('.zcr-status')).toContainText('1 in der Warteschlange');
  await expect(page.locator('.zcr-status')).toContainText('1 in der Warteschlange');
  // The same local comment ID belongs to a different video and remains addable.
  await expect(
    second.getByRole('button', { name: 'Dieser Kommentar ist bereits in der Warteschlange' }),
  ).toHaveCount(1);
  await page.evaluate(() => {
    history.pushState({}, '', '/watch?v=third-video');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await expect(
    page
      .getByRole('button', {
        name: 'Kommentar von @person0 zur Warteschlange hinzufügen',
        exact: true,
      })
      .first(),
  ).toBeEnabled();
  await page
    .getByRole('button', {
      name: 'Kommentar von @person0 zur Warteschlange hinzufügen',
      exact: true,
    })
    .first()
    .click();
  await expect(engine.locator('#queue')).toContainText('2 weitere Kommentare');
  await second.getByRole('combobox', { name: 'Stimmenmodus' }).selectOption('sakura');
  await expect(page.getByRole('combobox', { name: 'Stimmenmodus' })).toHaveValue('sakura');
  if (process.env.ZCR_EVIDENCE_DIR)
    await second.screenshot({ path: join(process.env.ZCR_EVIDENCE_DIR, 'shared-queue.png') });
  await page.close();
  await expect(second.locator('.zcr-status')).toContainText('Pausiert');
  await expect(engine.locator('#queue')).toContainText('2 weitere Kommentare');
  await second.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(second.locator('.zcr-current')).toContainText('Sakura');
  await expect(second.locator('.zcr-status')).toContainText('1 in der Warteschlange');
  // Explicit Vorlesen replaces the shared queue, regardless of its previous source.
  await second
    .getByRole('button', { name: 'Kommentar von @person2 vorlesen', exact: true })
    .first()
    .click();
  await expect(second.locator('.zcr-current')).toContainText('@person2');
  await expect(second.locator('.zcr-status')).toContainText('0 in der Warteschlange');
});

test('pending comments survive video navigation and a closed source before activation', async () => {
  const engine = ctx.pages().find((p) => p.url().endsWith('/engine.html'))!;
  await page
    .getByRole('button', {
      name: 'Kommentar von @person0 zur Warteschlange hinzufügen',
      exact: true,
    })
    .first()
    .click();
  await page.goto('https://www.youtube.com/watch?v=another-video');
  await page
    .getByRole('button', {
      name: 'Kommentar von @person1 zur Warteschlange hinzufügen',
      exact: true,
    })
    .first()
    .click();
  await expect(engine.locator('#queue')).toContainText('2 weitere Kommentare');
  await page.close();
  await expect(engine.locator('#queue')).toContainText('2 weitere Kommentare');
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(engine.locator('#current')).toContainText('@person0');
  await expect(engine.locator('#queue')).toContainText('1 weitere Kommentare');
  await engine.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(engine.locator('#current')).toContainText('@person1');
});

test('reinitializing content on an already-open YouTube tab needs no reload or duplicate controls', async () => {
  const worker = ctx.serviceWorkers()[0]!;
  let engine = ctx.pages().find((p) => p.url().endsWith('/engine.html'))!;
  for (let attempt = 0; attempt < 2; attempt++) {
    await engine.close();
    await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
      for (const tab of tabs)
        if (tab.id != null)
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            // Simulate an existing document whose old content context is gone.
            func: () => {
              (globalThis as any).zonosCommentReader?.dispose();
            },
          });
    });
    await expect(page.locator('[data-zcr="toolbar"]')).toHaveCount(0);
    engine = await ctx.newPage();
    await engine.goto(`chrome-extension://${extensionId}/engine.html`);
    await expect(page.locator('[data-zcr="toolbar"]')).toHaveCount(1);
    await expect(page.locator('[data-zcr="comment-actions"]')).toHaveCount(12);
    await expect(page.locator('#zcr-content-style')).toHaveCount(1);
  }
  await engine.getByRole('button', { name: 'Stimmen starten' }).click();
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect(page.locator('.zcr-status')).toContainText('Wird vorgelesen');
});

test('navigating the engine tab away lets a subsequent request create a fresh engine', async () => {
  await page
    .getByRole('button', { name: 'Kommentar von @person0 vorlesen', exact: true })
    .first()
    .click();
  await expect.poll(() => ctx.pages().some((p) => p.url().includes('/engine.html'))).toBe(true);
  const engine = ctx.pages().find((p) => p.url().includes('/engine.html'))!;
  await expect(engine.locator('#queue')).toContainText('1 weitere Kommentare');
  await ctx.route('https://example.com/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>Another site</title>' }),
  );
  await engine.goto('https://example.com/');
  await expect(page.locator('.zcr-status')).toContainText('Stimmen-Tab verlassen');
  await page
    .getByRole('button', { name: 'Kommentar von @person1 vorlesen', exact: true })
    .first()
    .click();
  await expect
    .poll(() => ctx.pages().filter((p) => p.url().includes('/engine.html')).length)
    .toBe(1);
  const replacement = ctx.pages().find((p) => p.url().includes('/engine.html'))!;
  await expect(replacement.locator('#queue')).toContainText('1 weitere Kommentare');
});

test('a stale engine context is replaced without reload and late navigation cannot clear the new queue', async () => {
  const engine = ctx.pages().find((p) => p.url().endsWith('/engine.html'))!;
  // Simulate a lost receiver before the old page finishes leaving.
  await engine.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
  let release!: () => void;
  let requested!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await ctx.route('https://example.com/delayed', async (route) => {
    requested();
    await held;
    await route.fulfill({ contentType: 'text/html', body: '<title>Another site</title>' });
  });
  const navigation = engine.goto('https://example.com/delayed');
  try {
    await entered;
    await page
      .getByRole('button', {
        name: 'Kommentar von @person1 zur Warteschlange hinzufügen',
        exact: true,
      })
      .first()
      .click();
  } finally {
    release();
  }
  await navigation;
  await expect.poll(() => ctx.pages().some((p) => p.url().endsWith('/engine.html'))).toBe(true);
  const replacement = ctx.pages().find((p) => p !== engine && p.url().endsWith('/engine.html'))!;
  await expect(replacement.locator('#queue')).toContainText('1 weitere Kommentare');
  await replacement.getByRole('button', { name: 'Stimmen starten' }).click();
  await expect(page.locator('.zcr-current')).toContainText('@person1');
});
