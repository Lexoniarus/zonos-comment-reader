// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineApplication } from '../../src/engine/application';
import { initialState, type ReaderState } from '../../src/shared/contracts';

type Environment = ConstructorParameters<typeof EngineApplication>[0];
type Listener = Parameters<Environment['runtime']['onMessage']['addListener']>[0];

beforeEach(() => {
  document.body.innerHTML = [
    'status',
    'detail',
    'progress',
    'activate',
    'return-youtube',
    'transport',
    'pause',
    'next',
    'stop',
    'current',
    'queue',
    'voices',
    'version',
    'setup-step-download',
    'setup-step-ready',
  ]
    .map(
      (id) =>
        `<${id === 'progress' ? 'progress' : ['activate', 'return-youtube', 'pause', 'next', 'stop'].includes(id) ? 'button' : 'div'} id="${id}"></${id === 'progress' ? 'progress' : ['activate', 'return-youtube', 'pause', 'next', 'stop'].includes(id) ? 'button' : 'div'}>`,
    )
    .join('');
});

function setup(sendMessage = vi.fn(async (_message: unknown): Promise<unknown> => ({ ok: true }))) {
  const listeners = new Set<Listener>();
  let state = initialState();
  let emit!: (state: ReaderState) => void;
  const controller = {
    snapshot: () => state,
    activate: vi.fn(async () => {
      state = { ...state, status: 'ready' };
      emit(state);
    }),
    command: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
  };
  const environment: Environment = {
    document,
    window,
    supported: true,
    instanceId: 'test-instance',
    runtime: {
      id: 'extension',
      getURL: (path: string) => `chrome-extension://extension/${path}`,
      getManifest: () => ({ version: '0.1.1' }),
      sendMessage,
      onMessage: {
        addListener: (listener: Listener) => listeners.add(listener),
        removeListener: (listener: Listener) => listeners.delete(listener),
      },
    } as unknown as Environment['runtime'],
    tabs: {
      update: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
      query: vi.fn(async () => []),
    } as unknown as Environment['tabs'],
    storage: { get: vi.fn(async () => ({})) } as unknown as Environment['storage'],
    createController: (callback) => {
      emit = callback;
      return controller;
    },
  };
  return {
    app: new EngineApplication(environment),
    environment,
    controller,
    listeners,
    sendMessage,
    setState: (value: ReaderState) => {
      state = value;
      emit(value);
    },
  };
}

describe('engine application lifecycle', () => {
  it('waits for the initial handshake before enabling the first audio activation', async () => {
    let resolve!: (value: unknown) => void;
    const { app, controller } = setup(
      vi.fn(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      ),
    );
    const started = app.start();
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    const activate = document.getElementById('activate') as HTMLButtonElement;
    expect(activate.disabled).toBe(true);
    activate.click();
    expect(controller.activate).not.toHaveBeenCalled();
    resolve({ ok: true });
    await started;
    expect(activate.disabled).toBe(false);
    activate.click();
    await vi.waitFor(() => expect(controller.activate).toHaveBeenCalledTimes(1));
    await app.dispose();
  });
  it('owns one listener set and six voice chips, and releases controls on disposal', async () => {
    const { app, controller, listeners } = setup();
    await app.start();
    await app.start();
    expect(listeners.size).toBe(1);
    expect(document.querySelectorAll('#voices span')).toHaveLength(6);
    const activate = document.getElementById('activate') as HTMLButtonElement;
    activate.click();
    await Promise.resolve();
    expect(controller.activate).toHaveBeenCalledTimes(1);
    await app.dispose();
    expect(listeners.size).toBe(0);
    expect(document.querySelectorAll('#voices span')).toHaveLength(0);
    activate.click();
    expect(controller.activate).toHaveBeenCalledTimes(1);
    expect(controller.dispose).toHaveBeenCalledTimes(1);
    await app.start();
    expect(listeners.size).toBe(1);
    expect(document.querySelectorAll('#voices span')).toHaveLength(6);
    await app.dispose();
  });

  it('renders negative connection and state acknowledgements', async () => {
    const rejected = setup(
      vi.fn(async () => ({ ok: false, error: 'Dieser Stimmen-Tab ist nicht aktiv.' })),
    );
    await rejected.app.start();
    expect(document.getElementById('detail')!.textContent).toBe(
      'Dieser Stimmen-Tab ist nicht aktiv.',
    );
    expect(document.getElementById('activate')!.textContent).toBe('Erneut verbinden');
    rejected.sendMessage.mockResolvedValue({ ok: true });
    document.getElementById('activate')!.click();
    await vi.waitFor(() =>
      expect(document.getElementById('activate')!.textContent).toBe('Stimmen starten'),
    );
    await rejected.app.dispose();
    const stateRejected = setup(
      vi.fn(async (message: unknown) =>
        (message as { type: string }).type === 'engine:state'
          ? { ok: false, error: 'Verbindung verloren.' }
          : { ok: true },
      ),
    );
    await stateRejected.app.start();
    await Promise.resolve();
    expect(document.getElementById('detail')!.textContent).toBe('Verbindung verloren.');
    await stateRejected.app.dispose();
  });

  it.each(['rejection', 'negative acknowledgement'] as const)(
    'recovers publication after a transient state %s',
    async (failure) => {
      let failState = false;
      const { app, controller, sendMessage, setState } = setup(
        vi.fn(async (message: unknown): Promise<unknown> => {
          if ((message as { type: string }).type === 'engine:state' && failState) {
            if (failure === 'rejection') throw new Error('Kurzzeitig nicht erreichbar.');
            return { ok: false, error: 'Kurzzeitig nicht erreichbar.' };
          }
          return { ok: true };
        }),
      );
      await app.start();
      failState = true;
      setState({ ...initialState(), revision: 1 });
      await vi.waitFor(() =>
        expect(document.getElementById('detail')!.textContent).toBe('Kurzzeitig nicht erreichbar.'),
      );
      const activate = document.getElementById('activate') as HTMLButtonElement;
      expect(activate.hidden).toBe(false);
      expect(activate.disabled).toBe(false);
      failState = false;
      setState({ ...initialState(), revision: 2 });
      await vi.waitFor(() =>
        expect(document.getElementById('detail')!.textContent).not.toContain('Kurzzeitig'),
      );
      expect(sendMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: 'engine:state',
          state: expect.objectContaining({ revision: 2 }),
        }),
      );
      activate.click();
      await vi.waitFor(() => expect(controller.activate).toHaveBeenCalledTimes(1));
      await app.dispose();
    },
  );

  it('keeps activation retryable after a local engine error without clearing it on unrelated publish success', async () => {
    const { app, controller, setState } = setup();
    await app.start();
    controller.activate.mockRejectedValueOnce(new Error('Modell konnte nicht gestartet werden.'));
    const activate = document.getElementById('activate') as HTMLButtonElement;
    activate.click();
    await vi.waitFor(() =>
      expect(document.getElementById('detail')!.textContent).toBe(
        'Modell konnte nicht gestartet werden.',
      ),
    );
    setState({ ...initialState(), revision: 1, status: 'error', message: 'Modellfehler' });
    await Promise.resolve();
    expect(document.getElementById('detail')!.textContent).toBe(
      'Modell konnte nicht gestartet werden.',
    );
    expect(activate.hidden).toBe(false);
    expect(activate.disabled).toBe(false);
    activate.click();
    await vi.waitFor(() => expect(controller.activate).toHaveBeenCalledTimes(2));
    expect(document.getElementById('detail')!.textContent).not.toContain(
      'Modell konnte nicht gestartet werden.',
    );
    expect(document.body.dataset.status).toBe('ready');
    await app.dispose();
  });

  it('acknowledges commands without waiting for emitted state and returns to the source tab', async () => {
    const { app, listeners, environment, controller, setState } = setup(
      vi.fn(async (message: unknown) =>
        (message as { type: string }).type === 'engine:state'
          ? new Promise(() => {})
          : { ok: true },
      ),
    );
    await app.start();
    setState({ ...initialState(), status: 'ready' });
    controller.command.mockImplementation(async () => {
      setState({ ...initialState(), status: 'ready' });
    });
    const reply = vi.fn();
    const listener = [...listeners][0]!;
    expect(
      listener(
        { type: 'engine:command', command: { type: 'stop' }, sourceTabId: 12 },
        { id: 'extension', url: 'chrome-extension://extension/background.js' },
        reply,
      ),
    ).toBe(true);
    await Promise.resolve();
    expect(controller.command).toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        instanceId: 'test-instance',
        state: expect.objectContaining({ status: 'ready' }),
      }),
    );
    document.getElementById('return-youtube')!.click();
    await Promise.resolve();
    expect(environment.tabs.update).toHaveBeenCalledWith(12, { active: true });
    await app.dispose();
  });

  it('restores a voice before registering the engine and publishes only after acknowledgement', async () => {
    const { app, environment, controller, sendMessage, setState } = setup();
    environment.storage = {
      get: vi.fn(async () => ({ voiceMode: 'sakura' })),
    } as unknown as Environment['storage'];
    controller.command.mockImplementation(async () => {
      setState({ ...initialState(), voiceMode: 'sakura' });
    });
    await app.start();
    expect(controller.command).toHaveBeenCalledWith({
      type: 'set-voice',
      mode: 'sakura',
    });
    expect(sendMessage.mock.calls.map(([message]) => (message as { type: string }).type)).toEqual([
      'engine:ready',
      'engine:state',
    ]);
    await app.dispose();
  });
});
