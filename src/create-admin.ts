import { existsSync } from 'node:fs';
import { createAdmin } from './cli/create-admin.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const db = openDatabase(loadConfig().databasePath);
try {
  console.log(`Created the admin account ${await createAdmin(db, process.env)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
