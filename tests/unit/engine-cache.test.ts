import { stripTypeScriptTypes } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cacheSource, MODELS_REVISION } from '../../scripts/build-engine.mjs';

const BASE = `https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/${MODELS_REVISION}/web/`;
afterEach(() => vi.unstubAllGlobals());

function install(cache: {
  match: (url: string) => Promise<Response | undefined>;
  put: (url: string, value: Response) => Promise<void>;
}) {
  vi.stubGlobal('caches', { open: vi.fn(async () => cache) });
  const code = stripTypeScriptTypes(cacheSource(['one']), { mode: 'strip' }).replace(
    /^export /gm,
    '',
  );
  // Evaluate the generated upstream helper in isolation; production bundles contain no eval.
  return new Function(`${code}\nreturn { flushModelCache, selectedVoices };`)() as {
    flushModelCache(): Promise<void>;
    selectedVoices<T extends { id: string }>(voices: T[]): T[];
  };
}

describe('pinned model asset cache', () => {
  it('serves manifests, voices, companions, LACI, and optional 404s offline after a fresh context', async () => {
    const entries = new Map<string, Response>();
    const cache = {
      match: async (url: string) => entries.get(url)?.clone(),
      put: async (url: string, response: Response) => {
        entries.set(url, new Response(await response.arrayBuffer(), { status: response.status }));
      },
    };
    const network = vi.fn(
      async (url: string) =>
        new Response('asset', { status: url.endsWith('optional.json') ? 404 : 200 }),
    );
    vi.stubGlobal('fetch', network);
    const first = install(cache);
    const paths = [
      'backbone/manifest.json',
      'voices/voices.json',
      'voices/Liesel.embedding.npy',
      'voices/Liesel.mp3',
      'companions/steer.gguf',
      'laci/index.json',
      'laci/de.json',
      'optional.json',
    ];
    for (const path of paths) await (await fetch(BASE + path)).text();
    await first.flushModelCache();
    expect(network).toHaveBeenCalledTimes(paths.length);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const restarted = install(cache);
    for (const path of paths) {
      const response = await fetch(BASE + path);
      expect(response.status).toBe(path.endsWith('optional.json') ? 404 : 200);
      expect(await response.text()).toBe('asset');
    }
    await restarted.flushModelCache();
  });

  it('does not cache unrelated origins or a different model revision', async () => {
    const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => {}) };
    const network = vi.fn(async () => new Response('network'));
    vi.stubGlobal('fetch', network);
    const helper = install(cache);
    await fetch('https://example.com/other');
    await fetch(`${BASE.replace(MODELS_REVISION, 'main')}voices/voices.json`);
    await helper.flushModelCache();
    expect(network).toHaveBeenCalledTimes(2);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('leaves real shard filenames to the upstream streaming cache without cloning them', async () => {
    const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => {}) };
    const response = new Response('weights');
    const clone = vi.spyOn(response, 'clone');
    const network = vi.fn(async () => response);
    vi.stubGlobal('fetch', network);
    const helper = install(cache);
    expect(await fetch(`${BASE}backbone/shard-000.bin`)).toBe(response);
    await helper.flushModelCache();
    expect(network).toHaveBeenCalledWith(`${BASE}backbone/shard-000.bin`, undefined);
    expect(cache.match).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(clone).not.toHaveBeenCalled();
  });

  it('reports a storage failure before promising a cached-ready engine', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('asset')),
    );
    const helper = install({
      match: async () => undefined,
      put: async () => {
        throw new Error('quota');
      },
    });
    await fetch(`${BASE}backbone/manifest.json`);
    await expect(helper.flushModelCache()).rejects.toThrow('Browserspeicher');
  });
});
