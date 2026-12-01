/**
 * E2E database isolation guard.
 *
 * Every E2E spec must run against a dedicated LOCAL MongoDB database whose
 * name starts with `hakathon-test`. This module is the single enforcement
 * point: it is executed from the Vitest setup file (covering ALL e2e specs,
 * including the root test/*.e2e-spec.ts files that boot AppModule directly)
 * and again inside createTestApp() before the Nest app — and therefore any
 * MongoDB connection or collection wipe — is created.
 *
 * Error messages never include the URI or credentials.
 */

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const TEST_DB_PREFIX = 'hakathon-test';
const ISOLATED_MARKER = 'E2E_MONGODB_URI_ISOLATED';

export function assertTestMongoUri(uri: string | undefined): asserts uri is string {
  if (!uri || typeof uri !== 'string') {
    throw new Error(
      'E2E tests require MONGODB_URI to point at a dedicated local test database',
    );
  }
  if (uri.startsWith('mongodb+srv://')) {
    throw new Error(
      'E2E tests cannot use mongodb+srv URIs (managed Atlas clusters)',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('E2E tests require a valid mongodb:// connection URI');
  }
  if (parsed.protocol !== 'mongodb:') {
    throw new Error('E2E tests require a mongodb:// connection URI');
  }

  // URL.hostname keeps the brackets on IPv6 literals; strip them.
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      'E2E tests may only connect to MongoDB on localhost (127.0.0.1, localhost or ::1)',
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName.startsWith(TEST_DB_PREFIX)) {
    throw new Error(
      'E2E tests may only use databases named hakathon-test*',
    );
  }
}

/**
 * Asserts the configured URI is a safe local test database, then appends the
 * Vitest worker id so parallel workers never share a database. Idempotent
 * within a worker via E2E_MONGODB_URI_ISOLATED — safe to call from both the
 * setup file and createTestApp().
 */
export function ensureIsolatedTestMongoUri(): string {
  const current = process.env.MONGODB_URI;
  assertTestMongoUri(current);

  const workerId = process.env.VITEST_WORKER_ID ?? '0';
  if (process.env[ISOLATED_MARKER] === `v1:${workerId}`) {
    return current;
  }

  const isolated = `${current}-${workerId}`;
  // The suffixed name still satisfies the guard (hakathon-test*).
  assertTestMongoUri(isolated);
  process.env.MONGODB_URI = isolated;
  process.env[ISOLATED_MARKER] = `v1:${workerId}`;
  return isolated;
}
