// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentApplication } from '../../src/content/application';
import { initialState } from '../../src/shared/contracts';

function runtimeStub() {
  const listeners = new Set<(message: unknown) => void>();
  const sendMessage = vi.fn(
    async (_message: unknown): Promise<unknown> => ({ ok: true, state: initialState(), tabId: 7 }),
  );
  const runtime = {
    sendMessage,
    onMessage: {
      addListener: vi.fn((listener) => listeners.add(listener)),
      removeListener: vi.fn((listener) => listeners.delete(listener)),
    },
  } as unknown as Pick<typeof chrome.runtime, 'sendMessage' | 'onMessage'>;
  return { runtime, listeners, sendMessage };
}

beforeEach(() => {
  vi.useFakeTimers();
  document.head.replaceChildren();
  document.body.innerHTML =
    '<ytd-comments id="comments"><ytd-comments-header-renderer></ytd-comments-header-renderer><ytd-comment-view-model data-comment-id="one"><a id="author-text" href="/@alice">@Alice</a><div id="content-text">Hallo Welt</div></ytd-comment-view-model></ytd-comments>';
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const runtime = runtimeStub();
  const app = new ContentApplication({
    document,
    window,
    runtime: runtime.runtime,
    MutationObserver,
    getUrl: () => 'https://www.youtube.com/watch?v=video123',
  });
  return { app, ...runtime };
}

describe('content application lifecycle', () => {
  it.each(['idle', 'playing', 'paused'] as const)(
    'appends up to ten freshly read comments when the reader is %s',
    async (status) => {
      const source = document.querySelector<HTMLElement>('ytd-comment-view-model')!;
      for (let index = 2; index <= 12; index++) {
        const element = source.cloneNode(true) as HTMLElement;
        element.dataset.commentId = `comment-${index}`;
        source.parentElement!.append(element);
      }
      const { app, listeners, sendMessage } = setup();
      app.start();
      await vi.advanceTimersByTimeAsync(250);
      for (const listener of listeners)
        listener({ type: 'reader:state', state: { ...initialState(), status } });
      document.querySelector('#content-text')!.textContent = 'Aktueller Kommentartext';
      const batch = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === '10 geladene Kommentare',
      )!;
      batch.click();
      await Promise.resolve();
      expect(sendMessage).toHaveBeenLastCalledWith({
        type: 'reader:command',
        command: {
          type: 'enqueue',
          comments: [
            expect.objectContaining({
              id: 'one',
              videoId: 'video123',
              text: 'Aktueller Kommentartext',
            }),
            ...Array.from({ length: 9 }, (_, index) =>
              expect.objectContaining({ id: `comment-${index + 2}`, videoId: 'video123' }),
            ),
          ],
        },
      });
      expect(batch.title).toContain('Hängt');
      app.dispose();
    },
  );

  it('refreshes missed playback state when returning to the tab, without losing a newer broadcast', async () => {
    const { app, listeners, sendMessage } = setup();
    app.start();
    await vi.advanceTimersByTimeAsync(250);
    let resolve!: (value: unknown) => void;
    sendMessage.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    window.dispatchEvent(new Event('focus'));
    for (const listener of listeners)
      listener({
        type: 'reader:state',
        state: { ...initialState(), revision: 2, status: 'paused', message: 'Pausiert' },
      });
    resolve({ ok: true, state: initialState() });
    await Promise.resolve();
    expect(document.querySelector('.zcr-status')?.textContent).toContain('Pausiert');
    sendMessage.mockResolvedValue({
      ok: true,
      state: { ...initialState(), revision: 3, status: 'ready', message: 'Stimmen bereit.' },
    });
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await Promise.resolve();
    expect(document.querySelector('.zcr-status')?.textContent).toContain('Stimmen bereit.');
    app.dispose();
  });
  it('starts once, removes controls and callbacks, and restarts without duplicates', async () => {
    const { app, listeners, sendMessage } = setup();
    app.start();
    app.start();
    await vi.advanceTimersByTimeAsync(250);
    expect(listeners.size).toBe(1);
    expect(document.querySelectorAll('[data-zcr="toolbar"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-zcr="comment-actions"]')).toHaveLength(1);
    const oldPlay = document.querySelector<HTMLButtonElement>(
      '[aria-label="Kommentar von @Alice vorlesen"]',
    )!;
    app.dispose();
    expect(listeners.size).toBe(0);
    expect(document.querySelectorAll('[data-zcr], #zcr-content-style')).toHaveLength(0);
    sendMessage.mockClear();
    oldPlay.click();
    document.dispatchEvent(new Event('yt-navigate-finish'));
    window.dispatchEvent(new Event('popstate'));
    document.querySelector('#content-text')!.textContent = 'Geändert';
    await vi.advanceTimersByTimeAsync(250);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('[data-zcr]')).toBeNull();
    app.start();
    await vi.advanceTimersByTimeAsync(250);
    expect(listeners.size).toBe(1);
    expect(document.querySelectorAll('[data-zcr="toolbar"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-zcr="comment-actions"]')).toHaveLength(1);
    document
      .querySelector<HTMLButtonElement>('[aria-label="Kommentar von @Alice vorlesen"]')!
      .click();
    await Promise.resolve();
    expect(
      sendMessage.mock.calls.filter(
        ([message]) => (message as { type: string }).type === 'reader:command',
      ),
    ).toHaveLength(1);
    app.dispose();
  });

  it('shows a rejected command acknowledgement and reads current comment text', async () => {
    const { app, sendMessage } = setup();
    app.start();
    await vi.advanceTimersByTimeAsync(250);
    document.querySelector('#content-text')!.textContent = 'Aktueller Text';
    sendMessage.mockImplementation(async (message: unknown) =>
      (message as { type: string }).type === 'reader:command'
        ? { ok: false, error: 'Stimmen-Tab ist nicht mehr erreichbar.' }
        : { ok: true },
    );
    document
      .querySelector<HTMLButtonElement>('[aria-label="Kommentar von @Alice vorlesen"]')!
      .click();
    await Promise.resolve();
    expect(document.querySelector('.zcr-status')?.textContent).toBe(
      'Stimmen-Tab ist nicht mehr erreichbar.',
    );
    expect(document.querySelector<HTMLButtonElement>('.zcr-setup')?.hidden).toBe(false);
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: 'reader:command',
      command: { type: 'play', comments: [expect.objectContaining({ text: 'Aktueller Text' })] },
    });
    app.dispose();
  });

  it('ignores a pending response after disposal', async () => {
    const { app, sendMessage } = setup();
    let resolve!: (value: unknown) => void;
    sendMessage.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    app.start();
    app.dispose();
    resolve({ ok: false, error: 'Late failure' });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(250);
    expect(document.querySelector('[data-zcr]')).toBeNull();
  });

  it('keeps controls alive for a document restored from the browser back-forward cache', async () => {
    const { app, listeners, sendMessage } = setup();
    app.start();
    await vi.advanceTimersByTimeAsync(250);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(listeners.size).toBe(1);
    document
      .querySelector<HTMLButtonElement>('[aria-label="Kommentar von @Alice vorlesen"]')!
      .click();
    await Promise.resolve();
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'reader:command' }),
    );
    app.dispose();
  });
});
