const DEV_JWT_SECRET = 'ashoka_cms_dev_jwt_secret_change_in_production_2026';

// PRD §6: the fallback dev secret is only tolerated outside production.
export const JWT_SECRET: string = process.env.JWT_SECRET
  ?? (process.env.NODE_ENV === 'production'
    ? (() => {
        throw new Error('JWT_SECRET environment variable is required when NODE_ENV=production');
      })()
    : DEV_JWT_SECRET);

export const ACCESS_TOKEN_EXPIRES_IN = '1d';
export const ACCESS_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
