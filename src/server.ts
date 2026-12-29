import { createApp } from './app.js';
import { loadConfig, readEnvironment } from './config.js';
import { createContainer } from './container.js';
import { openDatabase } from './db/index.js';

const config = loadConfig(readEnvironment());
const db = openDatabase(config.databasePath);
const services = createContainer({ config, db });
const server = createApp({ config, db, services, log: console.log }).listen(
  config.port,
  (error) => {
    if (error) throw error;
    console.log(`Good Phone API listening on http://localhost:${config.port}`);
    if (config.jwtSecretIsEphemeral) {
      console.warn(
        'JWT_SECRET is empty: using a random secret, sessions end when the server stops',
      );
    }
  },
);

/** Lets running requests finish, but not for longer than most hosts wait before they kill. */
function shutdown() {
  setTimeout(() => {
    server.closeAllConnections();
  }, 8000).unref();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
