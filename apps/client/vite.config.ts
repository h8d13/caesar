import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { noiseSuppressionAudioWorkletVitePlugin } from '@workadventure/noise-suppression/vite';
import path from 'path';
import { defineConfig, lazyPlugins } from 'vite-plus';
import pkg from './package.json' with { type: 'json' };
// lives in public/ so it ships to dist and /manifest.json resolves in prod
import manifest from './public/manifest.json' with { type: 'json' };
import dumpDevMaps from './vite-plugin-dump-dev-maps.ts';
import noChunkCycles from './vite-plugin-no-chunk-cycles.ts';
import precompress from './vite-plugin-precompress.ts';

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
    plugins: lazyPlugins(() => [
        // React Compiler (native oxc port): memoizes handlers and JSX so a
        // form/parent change only re-renders what read the changed value.
        // Dev logs skipped components (try/finally, rule suppressions).
        react({ compiler: { logDiagnostics: command === 'serve' } }),
        tailwindcss(),
        // dev only: serves the package's worklet, Wasm and model raw, so
        // vite does not inject its client runtime into the worklet scope
        noiseSuppressionAudioWorkletVitePlugin(),
        dumpDevMaps({ outDir: '.vite-devmaps' }),
        noChunkCycles(),
        precompress(),
        {
            name: 'inject-app-name',
            transformIndexHtml: (html) =>
                html.replace(/%APP_NAME%/g, manifest.name)
        }
    ]),
    server: {
        // Forward HTTP server routes to the Node server on :4991 so dev is same-origin.
        // tRPC WebSocket connects directly to :4991 (no CORS preflight on WS).
        proxy: {
            '/info': 'http://localhost:4991',
            '/healthz': 'http://localhost:4991',
            '/login': 'http://localhost:4991',
            '/logout': 'http://localhost:4991',
            '/session': 'http://localhost:4991',
            '/e2ee': 'http://localhost:4991',
            '/upload': 'http://localhost:4991',
            '/public': 'http://localhost:4991',
            // off-site images and link preview pictures (helpers/media-url)
            '/proxy': 'http://localhost:4991'
        }
    },
    assetsInclude: ['**/*.wasm'],
    build: {
        target: 'esnext',
        chunkSizeWarningLimit: 1000,
        // re-render profiling (prod-dev): maps fiber function locations back
        // to source, components are mostly anonymous memo() arrows
        sourcemap: !!process.env.CAESAR_PROFILE,
        // small ?url scripts (audio worklets) would otherwise inline as
        // data: URLs, which script-src deliberately does not allow
        assetsInlineLimit: (filePath) =>
            filePath.endsWith('.js') ? false : undefined
    },
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, './src'),
            // profiling builds record fiber timings (actualDuration) and
            // enable the DevTools Profiler, see scripts/rerender/hook.js
            ...(process.env.CAESAR_PROFILE
                ? { 'react-dom/client': 'react-dom/profiling' }
                : {})
        }
    },
    define: {
        VITE_APP_NAME: JSON.stringify(manifest.name),
        VITE_APP_VERSION: JSON.stringify(pkg.version),
        VITE_APP_REPO_URL: JSON.stringify(manifest.repository)
    }
}));
