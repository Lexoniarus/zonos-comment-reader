/** Build the reviewed Zonos browser runtime. Downloads source/build tools, never model weights. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import configuration from '../config/zonos.json' with { type: 'json' };

export const COMMIT = configuration.engineCommit;
export const MODELS_REVISION = configuration.modelsRevision;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repository = `https://github.com/${configuration.engineRepository}.git`;
/** @param {string | Uint8Array} data */
const hash = (data) => createHash('sha256').update(data).digest('hex');

/** @param {string} command @param {string[]} args @param {string} cwd */
function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: 'inherit', shell: false });
}
/** @param {string[]} args @param {string} cwd */
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}
/** @param {string} source @param {string} oldText @param {string} newText */
function replace(source, oldText, newText) {
  if (!source.includes(oldText))
    throw new Error(`Pinned source did not contain expected fragment: ${oldText.slice(0, 100)}`);
  return source.replace(oldText, newText);
}

/** Keep vendored notices identical across Windows and Linux source checkouts. @param {string} source @param {string} destination */
function copyNotice(source, destination) {
  writeFileSync(destination, readFileSync(source, 'utf8').replaceAll('\r\n', '\n'));
}

/** Cache every pinned model request, including small metadata files. @param {string[]} speakerIds */
export function cacheSource(speakerIds) {
  return `// Zonos Comment Reader: pinned data cache, no remote executable code.
export const CACHE_NAME = 'zcr-models-${MODELS_REVISION}';
const BASE = 'https://huggingface.co/${configuration.modelsRepository}/resolve/${MODELS_REVISION}/web/';
const IDS = new Set<string>(${JSON.stringify(speakerIds)});
export function selectedVoices<T extends { id: string }>(voices: T[]): T[] {
  const selected = voices.filter(v => IDS.has(v.id));
  if (selected.length !== IDS.size) throw new Error('The pinned model is missing a configured voice.');
  return selected;
}
const nativeFetch = globalThis.fetch.bind(globalThis);
const writes = new Set<Promise<void>>();
let cacheFailure: unknown;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' || !url.startsWith(BASE)) return nativeFetch(input, init);
  // The upstream shard loader already streams and stores these in the same cache.
  if (/^shard-[0-9]+[.]bin$/.test(new URL(url).pathname.split('/').pop() ?? '')) return nativeFetch(input, init);
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(url);
  if (hit) return hit;
  const response = await nativeFetch(input, init);
  // Keep optional 404s too: probing unsupported models must work when offline.
  if (response.ok || response.status === 404) {
    let writing: Promise<void>;
    writing = cache.put(url, response.clone()).catch(error => { cacheFailure = error; }).finally(() => writes.delete(writing));
    writes.add(writing);
  }
  return response;
};
export async function flushModelCache(): Promise<void> {
  while (writes.size) await Promise.all([...writes]);
  if (cacheFailure) {
    cacheFailure = undefined;
    throw new Error('Modelldaten konnten nicht dauerhaft gespeichert werden. Bitte freien Browserspeicher prüfen.');
  }
}
`;
}

/** @param {string} source */
export function patchClient(source) {
  source = `import { selectedVoices, flushModelCache } from './model-cache';\n${source}`;
  source = replace(
    source,
    'interface Pending {',
    'export function createEngine() {\ninterface Pending {',
  );
  source = replace(
    source,
    '  controller?: ReadableStreamDefaultController<Uint8Array>;',
    '  controller?: ReadableStreamDefaultController<Uint8Array>;\n  cleanup?: () => void;\n  cancel?: () => void;',
  );
  source = replace(
    source,
    'let ready = false;',
    'let ready = false;\nlet failure: Error | null = null;\nlet disposed = false;',
  );
  source = replace(
    source,
    'const send = (m: InMsg, transfer: Transferable[] = []) => worker.postMessage(m, transfer);',
    `const send = (m: InMsg, transfer: Transferable[] = []) => {
  if (disposed || failure) throw failure ?? new DOMException('Engine disposed', 'AbortError');
  worker.postMessage(m, transfer);
};
function fail(message: string): void {
  failure = new Error(message);
  initReject?.(failure);
  for (const p of pending.values()) {
    p.cleanup?.();
    p.reject(failure);
    try { p.controller?.error(failure); } catch {}
  }
  pending.clear();
  for (const callback of fatalCbs) callback(message);
}`,
  );
  source = replace(
    source,
    '      if (!ready) initReject?.(new Error(m.message));\n      else for (const cb of fatalCbs) cb(m.message);',
    '      fail(m.message);',
  );
  source = replace(
    source,
    "    case 'res': {",
    `    case 'request-error': {
      const p = pending.get(m.id);
      if (p) {
        const error = new Error(m.message);
        p.cleanup?.(); p.reject(error);
        try { p.controller?.error(error); } catch {}
        pending.delete(m.id);
      }
      break;
    }
    case 'res': {`,
  );
  source = replace(
    source,
    'const body = new ReadableStream<Uint8Array>({ start: c => { p.controller = c; } });',
    'const body = new ReadableStream<Uint8Array>({ start: c => { p.controller = c; }, cancel: () => p.cancel?.() });',
  );
  source = replace(
    source,
    '      pending.get(m.id)?.controller?.close();\n      pending.delete(m.id);',
    '      pending.get(m.id)?.controller?.close();\n      pending.get(m.id)?.cleanup?.();\n      pending.delete(m.id);',
  );
  source = replace(
    source,
    '  if (!ready) initReject?.(new Error(msg));\n  else for (const cb of fatalCbs) cb(msg);',
    '  fail(msg);',
  );
  source = replace(
    source,
    '  if (!ready) initReject?.(new Error(msg));\n  else for (const cb of fatalCbs) cb(msg);',
    '  fail(msg);',
  );
  source = replace(source, 'export interface InitOptions {', 'interface InitOptions {');
  source = replace(source, 'export async function decodeTo44k(', 'async function decodeTo44k(');
  source = replace(
    source,
    "  const voices = await fetchJson<{ id: string; file: string }[]>(voicesBase + 'voices.json');",
    "  const voices = selectedVoices(await fetchJson<{ id: string; file: string }[]>(voicesBase + 'voices.json'));",
  );
  source = replace(source, 'export const engine = {', 'const engine = {');
  source = replace(
    source,
    '    onProgress = progress;',
    "    if (disposed || failure) return Promise.reject(failure ?? new DOMException('Engine disposed', 'AbortError'));\n    onProgress = progress;",
  );
  source = replace(
    source,
    '      const voicesPcm = await defaultVoicesPcm(base);',
    "      const voicesPcm = await defaultVoicesPcm(base);\n      await flushModelCache();\n      if (disposed) throw new DOMException('Engine disposed', 'AbortError');",
  );
  source = replace(
    source,
    '      await started.promise;',
    '      await started.promise;\n      await flushModelCache();',
  );
  source = replace(source, 'export async function localFetch(', 'async function localFetch(');
  source = replace(
    source,
    '  const req = input instanceof Request ? input : null;',
    "  if (disposed || failure) throw failure ?? new DOMException('Engine disposed', 'AbortError');\n  const req = input instanceof Request ? input : null;",
  );
  source = replace(
    source,
    '      pending.delete(id);\n    };',
    "      pending.delete(id);\n      p.cleanup?.();\n    };\n    p.cancel = onAbort;\n    p.cleanup = () => signal.removeEventListener('abort', onAbort);",
  );
  source += `
  return { engine, localFetch, dispose() {
    if (disposed) return;
    const error = new DOMException('Engine disposed', 'AbortError');
    initReject?.(error);
    for (const p of pending.values()) {
      p.cleanup?.(); p.reject(error); try { p.controller?.error(error); } catch {}
    }
    pending.clear(); worker.terminate(); codecWorker.terminate();
    fatalCbs.length = encoderCbs.length = 0;
    disposed = true;
  } };
}
`;
  return source;
}

/** @param {string} source */
export function patchWorker(source) {
  source = `import { selectedVoices, flushModelCache } from './model-cache';\n${source}`;
  source = replace(
    source,
    "    voicesBase + 'voices.json');",
    "    voicesBase + 'voices.json').then(selectedVoices);",
  );
  source = replace(
    source,
    '  api = new Api(engine);',
    '  await flushModelCache();\n  api = new Api(engine);',
  );
  // A reader needs the standard speech decoder only; avoid irrelevant optional-model probes.
  source = replace(
    source,
    "const EXTRA_DECODERS = [{ dir: 'zac-full_mr', checkpoint: 'zac.gguf' }];",
    'const EXTRA_DECODERS: { dir: string; checkpoint: string }[] = [];',
  );
  source = replace(
    source,
    '  const edit = await editModels(gpu, base, cache, backbone, progress);',
    '  const edit = null;',
  );
  source = replace(
    source,
    "  | { type: 'end'; id: number };",
    "  | { type: 'end'; id: number }\n  | { type: 'request-error'; id: number; message: string };",
  );
  source = replace(
    source,
    '  } finally {\n    aborted.delete(id);',
    `  } catch (error) {
    post({ type: 'request-error', id, message: error instanceof Error ? error.message : String(error) });
    sink.end();
  } finally {
    aborted.delete(id);`,
  );
  return source;
}

/** @param {string[]} args */
export async function main(args = process.argv.slice(2)) {
  const sourceArg = args.indexOf('--source');
  const requestedSource = sourceArg < 0 ? repository : resolve(args[sourceArg + 1] ?? '');
  const source = join(ROOT, '.engine-source');
  if (!existsSync(join(source, '.git'))) {
    run('git', ['clone', '--filter=blob:none', '--no-checkout', requestedSource, source], ROOT);
  }
  // A local partial clone must fetch missing objects from the original public remote.
  run('git', ['remote', 'set-url', 'origin', repository], source);
  run('git', ['sparse-checkout', 'init', '--cone'], source);
  run(
    'git',
    [
      'sparse-checkout',
      'set',
      'servers/web',
      'servers/api',
      'model/src/zonos3/registries',
      'studio/src/lib',
      'third_party/licenses',
    ],
    source,
  );
  run('git', ['checkout', '--detach', COMMIT], source);
  if (git(['rev-parse', 'HEAD'], source).trim() !== COMMIT)
    throw new Error('Engine source must be the reviewed commit.');
  const web = join(source, 'servers/web');
  /** @param {string} path */
  const original = (path) => git(['show', `${COMMIT}:${path}`], source).replaceAll('\r\n', '\n');
  const ids = Object.values(configuration.voices).map((voice) => voice.speakerId);
  if (ids.length !== 6) throw new Error('Expected exactly six voice presets.');
  writeFileSync(join(web, 'src/client.ts'), patchClient(original('servers/web/src/client.ts')));
  writeFileSync(join(web, 'src/worker.ts'), patchWorker(original('servers/web/src/worker.ts')));
  const weights = original('servers/web/src/gpu/weights.ts');
  const cachedWeights = replace(
    replace(
      weights,
      "export const CACHE_NAME = 'zonos3-web-models-v6';",
      "import { CACHE_NAME } from '../model-cache';\nexport { CACHE_NAME };",
    ),
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Match the upstream source literally before patching it.
    'console.warn(`zonos3-web: not caching ${url}:`, e);',
    "throw new Error('Modelldaten konnten nicht dauerhaft gespeichert werden. Bitte freien Browserspeicher prüfen.');",
  );
  writeFileSync(join(web, 'src/gpu/weights.ts'), cachedWeights);
  writeFileSync(join(web, 'src/model-cache.ts'), cacheSource(ids));
  const generate = original('servers/web/src/api/generate.ts');
  writeFileSync(
    join(web, 'src/api/generate.ts'),
    replace(
      generate,
      "      if (!started) throw err;\n      console.error('generate:', err);",
      '      throw err;',
    ),
  );
  const router = original('servers/web/src/api/router.ts');
  writeFileSync(
    join(web, 'src/api/router.ts'),
    replace(
      router,
      "        console.error('engine api:', err);\n        sink.end();\n        return;",
      '        throw err;',
    ),
  );

  const tools = join(source, '.zcr-build-tools');
  mkdirSync(tools, { recursive: true });
  writeFileSync(
    join(tools, 'package.json'),
    JSON.stringify({ private: true, type: 'module', dependencies: { vite: '8.4.4' } }, null, 2),
  );
  const savedToolLock = join(ROOT, 'vendor/zonos/build-tools-lock.json');
  if (existsSync(savedToolLock)) copyFileSync(savedToolLock, join(tools, 'package-lock.json'));
  const installCommand = existsSync(savedToolLock) ? 'ci' : 'install';
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  // npm.cmd is a Windows command script; invoke through the inherited npm CLI via node instead.
  const npmCli = process.env.npm_execpath;
  if (npmCli)
    run(
      process.execPath,
      [npmCli, installCommand, '--ignore-scripts', '--no-audit', '--no-fund'],
      tools,
    );
  else if (process.platform === 'win32') {
    const cli = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    run(
      process.execPath,
      [cli, installCommand, '--ignore-scripts', '--no-audit', '--no-fund'],
      tools,
    );
  } else run(npm, [installCommand, '--ignore-scripts', '--no-audit', '--no-fund'], tools);
  const config = `import { defineConfig } from 'vite';
export default defineConfig({ root: ${JSON.stringify(web)}, base: './', build: {
  outDir: 'dist', emptyOutDir: true, copyPublicDir: false, modulePreload: false, target: 'es2022',
  rollupOptions: { input: { engine: 'src/client.ts' }, preserveEntrySignatures: 'strict', output: {
    entryFileNames: '[name].js', chunkFileNames: '[name].js', assetFileNames: '[name][extname]'
  } }
}, worker: { format: 'es', rollupOptions: { output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' } } } });
`;
  const configPath = join(tools, 'vite.config.mjs');
  writeFileSync(configPath, config);
  run(
    process.execPath,
    [join(tools, 'node_modules/vite/bin/vite.js'), 'build', '--config', configPath],
    web,
  );
  const output = join(ROOT, 'vendor/zonos');
  mkdirSync(output, { recursive: true });
  copyFileSync(join(tools, 'package-lock.json'), join(output, 'build-tools-lock.json'));
  /** @type {Record<string, string>} */
  const files = {};
  for (const name of readdirSync(join(web, 'dist'))
    .filter((name) => name.endsWith('.js'))
    .sort()) {
    const bytes = readFileSync(join(web, 'dist', name));
    writeFileSync(join(output, name), bytes);
    files[name] = hash(bytes);
  }
  if (!files['engine.js'] || !files['worker.js'] || !files['codec-worker.js'])
    throw new Error('Engine build is missing an entry point.');
  copyNotice(join(source, 'LICENSE'), join(output, 'LICENSE.md'));
  copyNotice(join(source, 'NOTICE'), join(output, 'NOTICE'));
  const licenseOutput = join(output, 'licenses');
  mkdirSync(licenseOutput, { recursive: true });
  for (const name of readdirSync(join(source, 'third_party/licenses'))) {
    copyNotice(join(source, 'third_party/licenses', name), join(licenseOutput, name));
  }
  writeFileSync(
    join(output, 'CHARACTER_CHRONICLES_LICENSE.md'),
    `MIT License

Copyright (c) 2026 Alex

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`,
  );
  writeFileSync(
    join(output, 'provenance.json'),
    `${JSON.stringify(
      {
        repository: configuration.engineRepository,
        commit: COMMIT,
        modelsRevision: MODELS_REVISION,
        configurationSHA256: hash(readFileSync(join(ROOT, 'config/zonos.json'))),
        buildScriptSHA256: hash(readFileSync(fileURLToPath(import.meta.url))),
        buildTool: 'vite@8.4.4',
        changes: [
          'Per-instance engine lifecycle and fatal / streamed request error propagation',
          'Six selected voice presets',
          'Cache all pinned model assets including metadata and optional 404s',
          'Standard speech decoder only',
        ],
        files,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Built ${Object.keys(files).length} pinned engine modules in vendor/zonos.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await main();
