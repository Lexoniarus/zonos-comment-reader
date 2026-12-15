import { afterEach, describe, expect, it, vi } from 'vitest';

class WorkerStub {
  static instances: WorkerStub[] = [];
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string }) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { WorkerStub.instances.push(this); }
  emit(data: unknown) { this.onmessage?.({ data }); }
}
afterEach(() => { vi.unstubAllGlobals(); WorkerStub.instances = []; });

async function instance() {
  vi.stubGlobal('Worker', WorkerStub);
  vi.stubGlobal('location', { href: 'chrome-extension://test/engine.html' });
  // @ts-expect-error Vendored JavaScript is exercised directly to check the real worker wire adaptation.
  const module = await import('../../vendor/zonos/engine.js');
  return module.createEngine() as {
    localFetch(path: string, init?: RequestInit): Promise<Response>;
    dispose(): void;
  };
}

describe('vendored engine worker transport', () => {
  it('surfaces an inference error after streamed PCM and still accepts a subsequent request', async () => {
    const engine = await instance();
    const worker = WorkerStub.instances[0];
    const responsePromise = engine.localFetch('/v2/generate', { method: 'POST', body: JSON.stringify({ text: 'Hallo' }) });
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
    const id = worker.postMessage.mock.lastCall![0].id;
    worker.emit({ type: 'res', id, status: 200, headers: { 'content-type': 'audio/pcm' } });
    const response = await responsePromise;
    const reader = response.body!.getReader();
    worker.emit({ type: 'chunk', id, data: new Float32Array([0.25]).buffer });
    expect((await reader.read()).value).toHaveLength(4);
    worker.emit({ type: 'request-error', id, message: 'generation failed midway' });
    worker.emit({ type: 'end', id });
    await expect(reader.read()).rejects.toThrow('generation failed midway');

    const second = engine.localFetch('/v2/health');
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledTimes(2));
    const nextId = worker.postMessage.mock.lastCall![0].id;
    worker.emit({ type: 'res', id: nextId, status: 200, headers: {} });
    worker.emit({ type: 'end', id: nextId });
    expect((await second).ok).toBe(true);
    engine.dispose();
  });

  it('rejects active streams on worker failure and terminates both workers on dispose', async () => {
    const engine = await instance();
    const worker = WorkerStub.instances[0];
    const responsePromise = engine.localFetch('/v2/generate');
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
    const id = worker.postMessage.mock.lastCall![0].id;
    worker.emit({ type: 'res', id, status: 200, headers: {} });
    const reader = (await responsePromise).body!.getReader();
    worker.onerror?.({ message: 'GPU disappeared' });
    await expect(reader.read()).rejects.toThrow('GPU disappeared');
    engine.dispose();
    for (const candidate of WorkerStub.instances) expect(candidate.terminate).toHaveBeenCalledTimes(1);
  });
});
