import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'recipe-library-ai',
    entrypoint: './index.ts',
    compatibilityDate: '2026-12-16',
    workersDev: true,
    env: {
      AI: bindings.ai(),
      IMPORT_KEY_HASH: bindings.secret(),
      LIMIT: bindings.rateLimit({ namespace: '831401', simple: { limit: 6, period: 60 } }),
      PIXABAY_KEY: bindings.secret(),
      PHOTO_LIMIT: bindings.rateLimit({ namespace: '831402', simple: { limit: 40, period: 60 } }),
      APP_ORIGIN: bindings.text('https://giesb004.github.io'),
    },
  },
});
