import { ensureIsolatedTestMongoUri } from './test-db-guard.js';

// Runs inside every Vitest worker before any e2e spec file is evaluated, so
// the guard fires — and the per-worker database suffix is applied — before
// AppModule (and its MongoDB connection) is ever created. This covers the
// root test/*.e2e-spec.ts files that do not go through createTestApp().
ensureIsolatedTestMongoUri();
