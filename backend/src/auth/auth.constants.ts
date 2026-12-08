const IS_TEST_ENV = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    if (configured.length < 16 && !IS_TEST_ENV) {
      throw new Error('JWT_SECRET must be at least 16 characters');
    }
    return configured;
  }
  if (IS_TEST_ENV) {
    return 'ashoka_cms_jest_test_jwt_secret_isolated_2026';
  }
  throw new Error('JWT_SECRET environment variable is required outside isolated test runs');
}

export const JWT_SECRET: string = resolveJwtSecret();

export const ACCESS_TOKEN_EXPIRES_IN = '1d';
export const ACCESS_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
