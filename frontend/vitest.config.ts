import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],

  test: {
    environment: 'jsdom',

    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
    ],

    exclude: [
      'node_modules/**',
      'dist/**',
      'e2e/**',
    ],

    setupFiles: ['./src/test/setup.ts'],

    globals: false,

    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,

    testTimeout: 10000,
    hookTimeout: 10000,

    coverage: {
      provider: 'v8',

      reporter: [
        'text',
        'html',
        'json-summary',
      ],

      include: [
        'src/api/**/*.ts',
        'src/auth/**/*.ts',
        'src/**/*.tsx',
      ],

      exclude: [
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        'src/test/**',
        'src/main.tsx',
      ],
    },
  },
});
