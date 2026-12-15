import { describe, expect, it, vi } from 'vitest';
import { BackgroundApplication } from '../../src/background/application';
import { type EngineCommandMessage, initialState } from '../../src/shared/contracts';
import { SerialExecutor } from '../../src/shared/serial-executor';

class TestEvent<Args extends unknown[]> {
  readonly listeners = new Set<(...args: Args) => unknown>();
  addListener = (listener: (...args: Args) => unknown) => {
    this.listeners.add(listener);
  };
  removeListener = (listener: (...args: Args) => unknown) => {
    this.listeners.delete(listener);
  };
  emit(...args: Args): void {
    for (const listener of this.listeners) listener(...args);
  }
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture() {
  const values: Record<string, unknown> = {};
  const tabRecords = new Map<number, { id: number; url: string }>([
    [1, { id: 1, url: 'https://www.youtube.com/watch?v=video1' }],
  ]);
  const session = {
    get: vi.fn(async (keys: string | string[]) =>
      Object.fromEntries(
        (typeof keys === 'string' ? [keys] : keys).map((key) => [key, values[key]]),
      ),
    ),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(values, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) delete values[key];
    }),
  };
  const onRemoved = new TestEvent<[number]>();
  const onUpdated = new TestEvent<[number, chrome.tabs.OnUpdatedInfo]>();
  const onMessage = new TestEvent<
    [unknown, chrome.runtime.MessageSender, (reply: unknown) => void]
  >();
  const onInstalled = new TestEvent<[chrome.runtime.InstalledDetails]>();
  const onClicked = new TestEvent<[]>();
  const tabs = {
    onRemoved,
    onUpdated,
    get: vi.fn(async (id: number) => {
      const tab = tabRecords.get(id);
      if (!tab) throw new Error('No tab');
      return tab;
    }),
    query: vi.fn(async () => []),
    create: vi.fn(async ({ url }: { url: string }) => {
      const tab = { id: 8, url };
      tabRecords.set(8, tab);
      return tab;
    }),
    update: vi.fn(async () => ({})),
    sendMessage: vi.fn(async (_id: number, _message: unknown): Promise<unknown> => ({ ok: true })),
  };
  const api = {
    runtime: {
      id: 'test',
      getURL: (path: string) => `chrome-extension://test/${path}`,
      onMessage,
      onInstalled,
    },
    tabs,
    storage: { session, local: { set: vi.fn(async () => {}) } },
    action: { onClicked },
  } as unknown as typeof chrome;
  const app = new BackgroundApplication(api);
  const source = {
    id: 'test',
    url: tabRecords.get(1)?.url,
    tab: { id: 1 },
  } as chrome.runtime.MessageSender;
  const engine = {
    id: 'test',
    url: 'chrome-extension://test/engine.html',
    tab: { id: 7 },
  } as chrome.runtime.MessageSender;
  function registerEngine() {
    Object.assign(values, { engineTabId: 7, engineReadyTab: 7, engineInstance: 'old' });
    tabRecords.set(7, { id: 7, url: engine.url ?? '' });
  }
  return {
    app,
    values,
    session,
    tabs,
    source,
    engine,
    registerEngine,
    tabRecords,
    onMessage,
    onInstalled,
    onClicked,
  };
}

const command: EngineCommandMessage = {
  type: 'engine:command',
  command: { type: 'pause' },
  sourceTabId: 1,
  videoId: 'video1',
};

describe('background ownership and delivery', () => {
  it('recovers the serial lane after a rejected operation while preserving order', async () => {
    const serial = new SerialExecutor();
    const order: number[] = [];
    const failed = serial.run(() => {
      order.push(1);
      throw new Error('failed');
    });
    const next = serial.run(() => {
      order.push(2);
      return 42;
    });
    await expect(failed).rejects.toThrow('failed');
    await expect(next).resolves.toBe(42);
    await serial.whenIdle();
    expect(order).toEqual([1, 2]);
  });

  it('accepts a later engine state after a transient session write failure', async () => {
    const { app, values, session, engine, registerEngine } = fixture();
    registerEngine();
    session.set.mockRejectedValueOnce(new Error('Storage unavailable'));
    const update = (revision: number) =>
      app.handleMessage(
        { type: 'engine:state', instanceId: 'old', state: { ...initialState(), revision } },
        engine,
      );
    expect(await update(1)).toEqual({ ok: false, error: 'Storage unavailable' });
    expect(await update(2)).toEqual({ ok: true });
    expect(values.readerState).toMatchObject({ revision: 2 });
  });

  it('returns a negative engine acknowledgement to the caller without requeuing it', async () => {
    const { app, values, tabs, source, registerEngine } = fixture();
    registerEngine();
    tabs.sendMessage.mockResolvedValueOnce({ ok: false, error: 'Audio failed' });
    expect(
      await app.handleMessage({ type: 'reader:command', command: command.command }, source),
    ).toEqual({ ok: false, error: 'Audio failed' });
    expect(values.pendingCommands).toBeUndefined();
    expect(values.engineReadyTab).toBe(7);
    expect(tabs.create).not.toHaveBeenCalled();
  });

  it('queues an undeliverable command when its receiver disappears', async () => {
    const { app, values, tabs, source, registerEngine } = fixture();
    registerEngine();
    tabs.sendMessage.mockRejectedValueOnce(new Error('No receiver'));
    expect(
      await app.handleMessage({ type: 'reader:command', command: command.command }, source),
    ).toMatchObject({ ok: true });
    expect(values.pendingCommands).toEqual([command]);
    expect(values.engineReadyTab).toBeUndefined();
  });

  it('serializes old-tab cleanup before registering a newly opened engine', async () => {
    const { app, values, session, tabs, source, registerEngine, tabRecords } = fixture();
    registerEngine();
    app.start();
    tabRecords.delete(7);
    const entered = deferred();
    const release = deferred();
    const originalRemove = session.remove.getMockImplementation();
    session.remove.mockImplementationOnce(async (keys) => {
      entered.resolve();
      await release.promise;
      await originalRemove?.(keys);
    });
    tabs.onRemoved.emit(7);
    await entered.promise;
    const playback = app.handleMessage(
      { type: 'reader:command', command: command.command },
      source,
    );
    await Promise.resolve();
    expect(tabs.create).not.toHaveBeenCalled();
    release.resolve();
    expect(await playback).toMatchObject({ ok: true });
    expect(values.engineTabId).toBe(8);
    expect(values.pendingCommands).toEqual([command]);
    app.dispose();
  });

  it('keeps unsent startup commands instead of dropping the queue on transport failure', async () => {
    const { app, values, tabs, engine } = fixture();
    values.pendingCommands = [command];
    tabs.sendMessage.mockRejectedValueOnce(new Error('No receiver'));
    expect(
      await app.handleMessage({ type: 'engine:ready', instanceId: 'new' }, engine),
    ).toMatchObject({ ok: false });
    expect(values.pendingCommands).toEqual([command]);
    expect(values.engineReadyTab).toBeUndefined();
  });

  it('ignores stale engine states and rejects malformed state snapshots', async () => {
    const { app, values, engine, registerEngine } = fixture();
    registerEngine();
    await app.handleMessage(
      { type: 'engine:state', instanceId: 'stale', state: { ...initialState(), revision: 99 } },
      engine,
    );
    expect(values.readerState).toBeUndefined();
    expect(
      await app.handleMessage(
        { type: 'engine:state', instanceId: 'old', state: { revision: 10 } },
        engine,
      ),
    ).toMatchObject({ ok: false });
  });

  it('registers listeners once and removes every owned listener on disposal', () => {
    const fixtureValue = fixture();
    fixtureValue.app.start();
    fixtureValue.app.start();
    const events = [
      fixtureValue.onMessage,
      fixtureValue.onInstalled,
      fixtureValue.onClicked,
      fixtureValue.tabs.onRemoved,
      fixtureValue.tabs.onUpdated,
    ];
    for (const event of events) expect(event.listeners.size).toBe(1);
    fixtureValue.app.dispose();
    fixtureValue.app.dispose();
    for (const event of events) expect(event.listeners.size).toBe(0);
  });
});
