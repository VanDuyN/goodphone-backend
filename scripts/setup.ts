import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { withSecret } from './setup/env-file.js';

// Prepares .env for a local start. What is already in it is kept.
const before = existsSync('.env') ? readFileSync('.env', 'utf8') : undefined;
const after = withSecret(before ?? readFileSync('.env.example', 'utf8'));

if (after === before) {
  console.log('.env is complete, nothing was changed');
} else {
  writeFileSync('.env', after, { mode: 0o600 });
  console.log(`${before === undefined ? 'Created .env' : 'Added to .env'}: a new JWT_SECRET`);
}
