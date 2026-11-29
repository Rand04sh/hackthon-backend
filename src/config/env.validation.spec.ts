import { validationSchema } from './env.validation.js';

describe('Environment validation', () => {
  const validEnv = {
    MONGODB_URI: 'mongodb://localhost:27017/hakathon',
    JWT_SECRET: 'a'.repeat(32),
    CLOUDINARY_CLOUD_NAME: 'demo',
    CLOUDINARY_API_KEY: '123456789012345',
    CLOUDINARY_API_SECRET: 'demo-secret',
  };

  it('accepts valid environment variables', () => {
    const result = validationSchema.validate(validEnv);

    expect(result.error).toBeUndefined();
  });

  it('rejects missing MongoDB URI', () => {
    const result = validationSchema.validate({
      JWT_SECRET: 'a'.repeat(32),
    });

    expect(result.error).toBeDefined();
  });

  it('rejects invalid MongoDB URI', () => {
    const result = validationSchema.validate({
      ...validEnv,
      MONGODB_URI: 'invalid-uri',
    });

    expect(result.error).toBeDefined();
  });

  it('rejects missing Cloudinary credentials', () => {
    const { CLOUDINARY_API_SECRET: _secret, ...env } = validEnv;
    const result = validationSchema.validate(env);

    expect(result.error).toBeDefined();
  });

  it('rejects a short JWT secret', () => {
    const result = validationSchema.validate({
      ...validEnv,
      JWT_SECRET: 'short',
    });

    expect(result.error).toBeDefined();
  });
});