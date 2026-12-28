import { validate } from './env.validation.js';

const requiredEnv = {
  DATABASE_URL: 'postgresql://jobpulse:jobpulse@localhost:5433/jobpulse',
  REDIS_URL: 'redis://localhost:6379',
};

describe('validate', () => {
  it('accepts a valid environment and converts PORT to a number', () => {
    const env = validate({
      ...requiredEnv,
      NODE_ENV: 'production',
      PORT: '4000',
      REED_API_KEY: 'test-key',
    });

    expect(env).toEqual({
      ...requiredEnv,
      NODE_ENV: 'production',
      PORT: 4000,
      REED_API_KEY: 'test-key',
    });
  });

  it('applies defaults for NODE_ENV and PORT', () => {
    const env = validate(requiredEnv);

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
  });

  it('throws when DATABASE_URL is missing', () => {
    expect(() => validate({ REDIS_URL: requiredEnv.REDIS_URL })).toThrow(
      'DATABASE_URL: is required',
    );
  });

  it('throws when a URL is invalid', () => {
    expect(() =>
      validate({ ...requiredEnv, DATABASE_URL: 'not-a-url' }),
    ).toThrow('DATABASE_URL: must be a valid URL');
  });

  it('lists every problem in one error', () => {
    expect(() => validate({ REDIS_URL: 'not-a-url' })).toThrow(
      /DATABASE_URL: is required[\s\S]*REDIS_URL: must be a valid URL/,
    );
  });
});
