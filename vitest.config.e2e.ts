
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Runs in every worker before any spec file: enforces the local
    // hakathon-test* database guard and applies the per-worker DB suffix,
    // including for root specs that bypass createTestApp().
    setupFiles: ['./test/e2e-db.setup.ts'],
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/hakathon-test',
      JWT_SECRET: 'test-secret-key-for-hakathon-backend-e2e-tests',
      // Dummy values: env validation requires them, but CloudinaryService is
      // overridden with a mock in every integration spec — no real calls.
      CLOUDINARY_CLOUD_NAME: 'test-cloud',
      CLOUDINARY_API_KEY: 'test-api-key',
      CLOUDINARY_API_SECRET: 'test-api-secret',
    },
  },
});
