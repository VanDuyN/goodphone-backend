import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
const db = openDatabase(config.databasePath);
const server = createApp({ config, db }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Good Phone API listening on http://localhost:${config.port}`);
  if (config.jwtSecretIsEphemeral) {
    console.warn('JWT_SECRET is empty: using a random secret, sessions end when the server stops');
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
