import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './lib/logger.js';

const isOrigin = (value: string) => URL.canParse(value) && new URL(value).origin === value;

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    JWT_SECRET: z
      .string({ error: 'Missing. `npm run setup` writes one into .env' })
      .min(32, 'Needs 32 characters or more. `npm run setup` fills in an empty one')
      .refine(
        (secret) => secret.length < 32 || new Set(secret).size >= 10,
        'Too easy to guess: use random characters',
      ),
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
    SMTP_URL: z
      .union([z.literal(''), z.url({ protocol: /^smtps?$/ })], 'Expected smtp:// or smtps://')
      .default(''),
    MAIL_FROM: z.string().trim().default(''),
    SHOP_EMAIL: z.union([z.literal(''), z.email()]).default(''),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    SHIPPING_FEE: z.coerce.number().int().nonnegative().default(30_000),
    COMPLETE_ORDERS_AFTER_DAYS: z.coerce.number().int().min(0).max(365).default(7),
    RETURN_DAYS: z.coerce.number().int().min(0).max(365).default(7),
  })
  .refine((env) => env.SMTP_URL === '' || env.MAIL_FROM.includes('@'), {
    path: ['MAIL_FROM'],
    message: 'Needed with SMTP_URL: the address that mails come from',
  });

export interface Config {
  env: 'development' | 'test' | 'production';
  port: number;
  logLevel: LogLevel;
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  databasePath: string;
  uploadDir: string;
  /** Web pages that may call the API from a browser. */
  corsOrigins: string[];
  /** How many reverse proxies stand in front, to find the real client address. */
  trustProxy: number;
  shippingFee: number;
  /** 0 leaves it to people. */
  completeOrdersAfterDays: number;
  returnDays: number;
  /** Who hears about new orders, cancelled ones and returns; undefined for nobody. */
  shopEmail: string | undefined;
  /** Undefined when this server cannot send mail. */
  mail: { smtpUrl: string; from: string } | undefined;
}

/** The environment, with `.env` filled in underneath. Nothing else reads `process.env`. */
export function readEnvironment(): NodeJS.ProcessEnv {
  if (existsSync('.env')) process.loadEnvFile('.env');
  return process.env;
}

/** Throws an error that names every wrong setting, but not its value. */
export function loadConfig(source: NodeJS.ProcessEnv): Config {
  // `SHIPPING_FEE=` in a file means "not set". Read as a number it would be 0: free delivery.
  const filledIn = Object.entries(source).filter(([, value]) => value?.trim());
  const { data: env, error } = schema.safeParse(Object.fromEntries(filledIn));
  if (error) {
    const problems = error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`The settings are not usable:\n${problems.join('\n')}`);
  }

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    jwtSecret: env.JWT_SECRET,
    accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    databasePath: env.DATABASE_PATH === ':memory:' ? ':memory:' : resolve(env.DATABASE_PATH),
    uploadDir: resolve(env.UPLOAD_DIR),
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    shippingFee: env.SHIPPING_FEE,
    completeOrdersAfterDays: env.COMPLETE_ORDERS_AFTER_DAYS,
    returnDays: env.RETURN_DAYS,
    shopEmail: env.SHOP_EMAIL || undefined,
    mail: env.SMTP_URL ? { smtpUrl: env.SMTP_URL, from: env.MAIL_FROM } : undefined,
  };
}
