import { cpSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin, build as viteBuild } from 'vite';
import pkg from './package.json' with { type: 'json' };

function extension(): Plugin {
  return {
    name: 'extension',
    async closeBundle() {
      await viteBuild({
        configFile: false,
        build: {
          outDir: 'dist',
          emptyOutDir: false,
          target: 'chrome120',
          lib: {
            entry: resolve('src/content/main.ts'),
            name: 'ZonosCommentReader',
            formats: ['iife'],
            fileName: () => 'content.js',
          },
          sourcemap: false,
        },
      });
      if (!existsSync('vendor/zonos/engine.js'))
        throw new Error('Engine fehlt. Zuerst npm run engine:build ausführen.');
      cpSync('vendor/zonos', 'dist/vendor/zonos', { recursive: true });
      for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md'])
        if (existsSync(file)) cpSync(file, `dist/${file}`);
      writeFileSync(
        'dist/manifest.json',
        JSON.stringify(
          {
            manifest_version: 3,
            name: 'Zonos Comment Reader',
            version: pkg.version,
            description:
              'YouTube-Kommentare mit sechs Stimmen vorlesen. Zonos Mini läuft lokal im Browser.',
            minimum_chrome_version: '120',
            permissions: ['storage', 'unlimitedStorage', 'scripting'],
            host_permissions: [
              'https://www.youtube.com/*',
              'https://huggingface.co/*',
              'https://*.hf.co/*',
              'https://*.huggingface.co/*',
            ],
            action: { default_title: 'Zonos-Stimmen öffnen' },
            icons: {
              '16': 'icons/16.png',
              '32': 'icons/32.png',
              '48': 'icons/48.png',
              '128': 'icons/128.png',
            },
            background: { service_worker: 'background.js', type: 'module' },
            content_scripts: [
              {
                matches: ['https://www.youtube.com/*'],
                js: ['content.js'],
                run_at: 'document_idle',
              },
            ],
            content_security_policy: {
              extension_pages:
                "script-src 'self'; object-src 'none'; worker-src 'self'; connect-src 'self' https://huggingface.co https://*.hf.co https://*.huggingface.co;",
            },
          },
          null,
          2,
        ),
      );
    },
  };
}
export default defineConfig({
  base: './',
  plugins: [extension()],
  build: {
    target: 'chrome120',
    outDir: 'dist',
    rollupOptions: {
      input: { engine: resolve('engine.html'), background: resolve('src/background/main.ts') },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
