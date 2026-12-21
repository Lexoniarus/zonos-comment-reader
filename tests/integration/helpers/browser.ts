import { resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page } from '@playwright/test';

export async function launchRealEngineContext(): Promise<BrowserContext> {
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
  return context;
}

export function collectBrowserErrors(context: BrowserContext): string[] {
  const errors: string[] = [];
  const watch = (page: Page) => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  };
  context.pages().forEach(watch);
  context.on('page', watch);
  return errors;
}

export async function openEnginePage(context: BrowserContext): Promise<Page> {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const url = `chrome-extension://${new URL(worker.url()).hostname}/engine.html`;
  // Installation opens its welcome page asynchronously. Existing profiles may open none.
  await expect
    .poll(() => context.pages().some((page) => page.url() === url), { timeout: 5000 })
    .toBe(true)
    .catch(() => undefined);
  let page = context.pages().find((candidate) => candidate.url() === url);
  if (!page) {
    page = await context.newPage();
    await page.goto(url);
  }
  await expect(page).toHaveTitle('Zonos Comment Reader · Stimmen');
  await expect(page.getByRole('button', { name: 'Stimmen starten', exact: true })).toBeEnabled();
  return page;
}

export async function readGpuAdapterInfo(page: Page) {
  return page.evaluate(async () => {
    const adapter = await (navigator as any).gpu.requestAdapter({
      powerPreference: 'high-performance',
    });
    if (!adapter) throw new Error('No WebGPU adapter');
    const info = adapter.info;
    return {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
      features: [...adapter.features] as string[],
    };
  });
}
