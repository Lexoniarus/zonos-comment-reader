import { describe, expect, it, vi } from 'vitest';
import { type EngineInstance, MODELS_URL, ZonosEngine } from '../../src/engine/zonos-engine';
import { VOICES } from '../../src/shared/voices';

function fixture(
  response: () => Response | Promise<Response> = () =>
    new Response(new Uint8Array(new Float32Array([0.1]).buffer)),
) {
  const instance: EngineInstance = {
    engine: { init: vi.fn(async () => {}), onFatal: vi.fn() },
    localFetch: vi.fn(async () => response()),
    dispose: vi.fn(),
  };
  const loadModule = vi.fn(async () => ({ createEngine: () => instance }));
  const engine = new ZonosEngine({ loadModule, gpuAvailable: () => true });
  return { instance, engine, loadModule };
}
async function collect(engine: ZonosEngine, signal = new AbortController().signal) {
  const chunks: number[] = [];
  for await (const pcm of engine.stream('Hallo Welt.', 'sakura', signal)) chunks.push(...pcm);
  return chunks;
}

describe('Zonos adapter', () => {
  it('pins model data, initializes once, and selects all six configured speakers with German output', async () => {
    const { engine, instance, loadModule } = fixture();
    await Promise.all([engine.initialize(() => {}), engine.initialize(() => {})]);
    expect(loadModule).toHaveBeenCalledTimes(1);
    expect(instance.engine.init).toHaveBeenCalledWith(expect.any(Function), {
      base: MODELS_URL,
      cache: true,
    });
    for (const voice of VOICES) {
      for await (const _ of engine.stream('Test.', voice.id, new AbortController().signal)) {
        /* drain */
      }
      const request = vi.mocked(instance.localFetch).mock.lastCall?.[1];
      expect(JSON.parse(String(request?.body))).toMatchObject({
        language: 'de',
        speaker_mode: 'embedding',
        speaker_embedding_id: voice.speakerId,
        decoder: 'keep2_plain',
        stream_codebooks: 10,
      });
    }
  });

  it('reassembles float32 samples split across arbitrary transport chunks', async () => {
    const samples = new Float32Array([0.25, -0.5, 0.125, 0]);
    const bytes = new Uint8Array(samples.buffer);
    const { engine } = fixture(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(bytes.slice(0, 3));
              controller.enqueue(bytes.slice(3, 5));
              controller.enqueue(bytes.slice(5, 13));
              controller.enqueue(bytes.slice(13));
              controller.close();
            },
          }),
        ),
    );
    await engine.initialize(() => {});
    expect(await collect(engine)).toEqual([...samples]);
  });

  it('rejects partial, empty, nonfinite, and unexpected-rate audio instead of playing corrupt samples', async () => {
    for (const response of [
      () => new Response(new Uint8Array([0, 0, 0])),
      () => new Response(new Uint8Array()),
      () => new Response(new Uint8Array(new Float32Array([Number.NaN]).buffer)),
      () =>
        new Response(new Uint8Array([0, 0, 0, 0]), { headers: { 'x-audio-sample-rate': '24000' } }),
    ]) {
      const { engine } = fixture(response);
      await engine.initialize(() => {});
      await expect(collect(engine)).rejects.toThrow();
    }
  });

  it('aborts a blocked read and cancels its underlying stream', async () => {
    const cancel = vi.fn();
    const { engine, instance } = fixture(() => new Response(new ReadableStream({ cancel })));
    await engine.initialize(() => {});
    const abort = new AbortController();
    const reading = collect(engine, abort.signal);
    await vi.waitFor(() => expect(instance.localFetch).toHaveBeenCalled());
    abort.abort();
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('propagates structured inference errors', async () => {
    const { engine } = fixture(() =>
      Response.json({ detail: 'Unknown speaker.' }, { status: 400 }),
    );
    await engine.initialize(() => {});
    await expect(collect(engine)).rejects.toThrow('Unknown speaker.');
  });

  it('can retry failed initialization and disposes workers when cancelled during startup', async () => {
    const { engine, instance } = fixture();
    vi.mocked(instance.engine.init).mockRejectedValueOnce(new Error('offline'));
    await expect(engine.initialize(() => {})).rejects.toThrow('offline');
    expect(instance.dispose).toHaveBeenCalledTimes(1);
    await engine.initialize(() => {});
    engine.dispose();
    expect(instance.dispose).toHaveBeenCalledTimes(2);
    const { engine: cancelled, loadModule } = fixture();
    const pending = cancelled.initialize(() => {});
    cancelled.dispose();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(loadModule).toHaveBeenCalledTimes(1);
  });

  it('reports absent WebGPU before importing worker code', async () => {
    const loadModule = vi.fn();
    const engine = new ZonosEngine({ loadModule, gpuAvailable: () => false });
    await expect(engine.initialize(() => {})).rejects.toThrow('WebGPU');
    expect(loadModule).not.toHaveBeenCalled();
  });
});
