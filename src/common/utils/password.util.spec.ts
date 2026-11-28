import { comparePassword, hashPassword } from './password.util.js';

describe('password util', () => {
  it('hashes a password and verifies it', async () => {
    const hashed = await hashPassword('secret123');

    expect(hashed).not.toBe('secret123');
    expect(hashed).toMatch(/^\$2[aby]\$/);
    await expect(comparePassword('secret123', hashed)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hashed = await hashPassword('secret123');

    await expect(comparePassword('wrong-password', hashed)).resolves.toBe(
      false,
    );
  });

  it('produces different hashes for the same password', async () => {
    const first = await hashPassword('secret123');
    const second = await hashPassword('secret123');

    expect(first).not.toBe(second);
  });
});
