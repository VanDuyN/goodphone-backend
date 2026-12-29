import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// The layers of docs/ARCHITECTURE.md. Each entry names what a file may not import.
const express = {
  regex: '^(express|multer)$',
  message: 'Only routes and middleware know about HTTP.',
};
const middleware = { regex: '/middleware/', message: 'Only routes use middleware.' };
const database = {
  regex: '^(better-sqlite3|drizzle-orm)(/|$)|/db/',
  allowTypeImports: true,
  message: 'Only repositories talk to the database.',
};
const composition = {
  regex: '/(app|config|container|server)\\.js$',
  allowTypeImports: true,
  message: 'Take what you need through the constructor; src/container.ts hands it over.',
};
const insideOtherModule = {
  regex: '^\\.\\./[a-z-]+/(?!index\\.js$)',
  message: "Use the other module's index.ts; the rest of it is private.",
};
const own = (...names) => ({
  regex: `^\\./(${names.join('|')})\\.js$`,
  allowTypeImports: true,
  message: 'This would turn the direction routes → service → repository around.',
});

const forbid = (files, ...patterns) => ({
  files,
  rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns }] },
});
const inModule = (file, ...patterns) =>
  forbid([`src/modules/*/${file}.ts`], composition, insideOtherModule, ...patterns);

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'node_modules/', 'data/', 'uploads/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: 'error',
    },
  },
  {
    // Commands talk to a person; the server writes its log as JSON.
    files: ['src/**/*.ts'],
    ignores: ['src/create-admin.ts'],
    rules: { 'no-console': 'error' },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/config.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'env', message: 'Settings are read in src/config.ts.' },
      ],
    },
  },
  // Files without a rule of their own, such as orders/status.ts, hold pure rules.
  inModule('*', express, middleware, database, own('routes', 'service', 'repository')),
  inModule('index', express, middleware, database),
  inModule('routes', database, own('repository')),
  inModule('service', express, middleware, database, own('routes', 'repository')),
  inModule('repository', express, middleware, own('routes', 'service', 'presenter')),
  forbid(['src/lib/**/*.ts'], {
    regex: '^\\.\\./',
    message: 'lib knows nothing about the rest of the source.',
  }),
  forbid(['src/middleware/**/*.ts'], composition, database),
  forbid(['src/db/**/*.ts'], express, {
    regex: '^\\.\\./(?!lib/)',
    message: 'db uses lib and nothing else.',
  }),
);
