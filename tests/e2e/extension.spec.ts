import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page, test } from '@playwright/test';

const fakeEngine = `export function createEngine() { return { engine: { async init(progress) { progress({loaded:1,total:1}); }, onFatal() {} }, async localFetch(path, options) { const body=JSON.parse(options.body); const count=44100*10; const pcm=new Float32Array(count); for(let i=0;i<count;i++) pcm[i]=0.1*Math.sin(i*0.07); return new Response(pcm.buffer, {headers:{'x-audio-sample-rate':'44100'}}); }, dispose() {} }; }`;
const fixture = `<!doctype html><html lang="de"><head><title>YouTube · Kommentar-Test</title><style>body{font-family:Arial;background:#fafafa;color:#161616;margin:0;padding:32px;max-width:1000px}ytd-comments,ytd-comment-view-model{display:block}ytd-comment-view-model{padding:18px;border-bottom:1px solid #ddd}#author-text{font-weight:bold;color:#444}#content-text{font-size:15px;line-height:1.6}header{font-size:25px;margin-bottom:32px}</style></head><body><header>YouTube · Kommentare</header><ytd-comments id="comments"><ytd-comments-header-renderer id="header"></ytd-comments-header-renderer>${Array.from({ length: 12 }, (_, i) => `<ytd-comment-view-model data-comment-id="c${i}"><a id="author-text" href="/@person${i % 7}">@person${i % 7}</a><p id="published-time-text"><a href="/watch?v=test-video&lc=c${i}">vor einer Stunde</a></p><div id="content-text">${i === 0 ? 'Eine schöne Idee. Diese Stimmen machen Kommentare lebendig.' : `Das ist Kommentar ${i + 1}. Vielen Dank für das Video!`}</div></ytd-comment-view-model>`).join('')}</ytd-comments></body></html>`;

let ctx: BrowserContext, page: Page, directory: string, extensionId: string;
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
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  if (process.env.ZCR_DEBUG) {
    sw.on('console', (m) => console.log('SW', m.text()));
    await sw.evaluate(() =>
      chrome.runtime.onMessage.addListener((m, s) => {
        console.log(
          'MESSAGE',
          m.type,
          m.command?.type,
          m.state?.status,
          m.state?.sourceTabId,
          s.url,
        );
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
  await welcome.reload();
  await expect(welcome.locator('#activate')).toBeEnabled();
  await ctx.route('https://www.youtube.com/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: fixture }),
  );
  page = await ctx.newPage();
  await page.goto('https://www.youtube.com/watch?v=test-video');
});
test.afterEach(async () => {
  await ctx?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test('real extension content → background → engine, playback and navigation', async () => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(page.getByRole('region', { name: 'Zonos Kommentar-Vorleser' })).toBeVisible();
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
  await expect(page.locator('.zcr-status')).toContainText('0 in der Warteschlange');
  await expect(engine.locator('#current')).toBeEmpty();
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

test('pause → stop → new speech resumes, and hard navigation stops it', async () => {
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
  await expect(engine.locator('#status')).toHaveText('Stimmen bereit');
  await expect(engine.locator('#current')).toBeEmpty();
});

test('same-video tabs have one owner and a duplicate engine cannot steal it', async () => {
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
  await expect(second.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled();
  const duplicate = await ctx.newPage();
  await duplicate.goto(`chrome-extension://${extensionId}/engine.html`);
  await expect(duplicate.locator('#detail')).toContainText('Ein Stimmen-Tab ist bereits geöffnet');
  await page.getByRole('button', { name: 'Stoppen', exact: true }).click();
  await expect(engine.locator('#current')).toBeEmpty();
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
