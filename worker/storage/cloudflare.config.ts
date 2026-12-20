import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'recipe-library-storage',
    entrypoint: './index.ts',
    compatibilityDate: '2026-12-19',
    workersDev: true,
    exports: { Library: exports.durableObject({ storage: 'sqlite' }) },
    env: {
      LIBRARY: bindings.durableObject({ worker: 'recipe-library-storage', exportName: 'Library' }),
      ACCESS_HASH: bindings.secret(),
      APP_ORIGIN: bindings.text('https://giesb004.github.io'),
    },
  },
});
