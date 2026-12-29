/// <reference types="vitest/config" />
import {defineConfig, loadEnv, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';

// Opens the TCP/TLS connection to a cross-origin API host while the JS is
// still downloading, so the first API call skips that handshake. API calls send
// cookies, so the preconnect must not set `crossorigin` (credentialed pool).
function preconnectApi(apiUrl: string | undefined): Plugin {
    let origin: string | null = null;
    try {
        if (apiUrl && /^https?:\/\//.test(apiUrl)) origin = new URL(apiUrl).origin;
    } catch {
        origin = null;
    }
    return {
        name: 'preconnect-api',
        apply: 'build',
        transformIndexHtml() {
            if (!origin) return [];
            return [
                {tag: 'link', attrs: {rel: 'preconnect', href: origin}, injectTo: 'head-prepend'},
                {tag: 'link', attrs: {rel: 'dns-prefetch', href: origin}, injectTo: 'head-prepend'},
            ];
        },
    };
}

export default defineConfig(({mode}) => {
    const env = loadEnv(mode, '.', '');
    const BACKEND = env.VITE_BACKEND_URL ?? 'http://localhost:8080';

    return {
        plugins: [react(), preconnectApi(env.VITE_API_URL)],
        resolve: {
            alias: {
                '@': new URL('./src', import.meta.url).pathname,
            },
        },
        build: {
            rollupOptions: {
                output: {
                    // Stable vendor chunks improve long-term caching across deploys.
                    manualChunks: {
                        react: ['react', 'react-dom', 'react-dom/client'],
                        router: ['react-router-dom'],
                        charts: ['lightweight-charts'],
                    },
                },
            },
        },
        test: {
            environment: 'jsdom',
            setupFiles: ['./src/test/setup.ts'],
            include: ['src/**/*.test.{ts,tsx}'],
            restoreMocks: true,
        },
        server: {
            proxy: {
                '/api/v2': {
                    target: BACKEND,
                    changeOrigin: true,
                    ws: true,          // proxy WebSocket upgrades (required for /api/v2/wss/market)
                    secure: BACKEND.startsWith('https'),
                    cookieDomainRewrite: 'localhost',
                },
            },
        },
    };
});