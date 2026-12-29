import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const isOrigin = (value: string) => URL.canParse(value) && new URL(value).origin === value;

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  JWT_SECRET: z.string().default(''),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  DATABASE_PATH: z.string().min(1).default('./data/goodphone.db'),
  UPLOAD_DIR: z.string().min(1).default('./uploads'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((list) =>
      list
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(
      z.array(z.url({ protocol: /^https?$/ }).refine(isOrigin, 'Expected only scheme and host')),
    ),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  SHIPPING_FEE: z.coerce.number().int().nonnegative().default(30_000),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  port: number;
  jwtSecret: string;
  /** True when no JWT_SECRET was given and a throwaway one is in use. */
  jwtSecretIsEphemeral: boolean;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  databasePath: string;
  uploadDir: string;
  /** Web pages that may call the API from a browser. */
  corsOrigins: string[];
  /** How many reverse proxies stand in front, to find the real client address. */
  trustProxy: number;
  shippingFee: number;
}

/** The environment, with `.env` filled in underneath. Nothing else reads `process.env`. */
export function readEnvironment(): NodeJS.ProcessEnv {
  if (existsSync('.env')) process.loadEnvFile('.env');
  return process.env;
}

export function loadConfig(source: NodeJS.ProcessEnv): Config {
  const env = schema.parse(source);
  const hasSecret = env.JWT_SECRET.length > 0;

  if (env.NODE_ENV === 'production' && env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production');
  }

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    jwtSecret: hasSecret ? env.JWT_SECRET : randomBytes(48).toString('hex'),
    jwtSecretIsEphemeral: !hasSecret,
    accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    databasePath: env.DATABASE_PATH === ':memory:' ? ':memory:' : resolve(env.DATABASE_PATH),
    uploadDir: resolve(env.UPLOAD_DIR),
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    shippingFee: env.SHIPPING_FEE,
  };
}
