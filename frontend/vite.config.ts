import {defineConfig, loadEnv} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({mode}) => {
    const env = loadEnv(mode, '.', '');
    const BACKEND = env.VITE_BACKEND_URL ?? 'http://localhost:8080';

    return {
        plugins: [react()],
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