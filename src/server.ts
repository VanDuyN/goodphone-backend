import { createApp } from './app.js';
import { loadConfig, readEnvironment } from './config.js';
import { createContainer } from './container.js';
import { openDatabase } from './db/index.js';
import { createLogger } from './lib/logger.js';

const config = loadConfig(readEnvironment());
const db = openDatabase(config.databasePath);
const logger = createLogger(config.logLevel);
const services = createContainer({ config, db, logger });
const server = createApp({ config, db, services, logger }).listen(config.port, (error) => {
  if (error) throw error;
  logger.info({ port: config.port }, 'listening');
  services.mailQueue.start();
});

/** Lets running requests finish, but not for longer than most hosts wait before they kill. */
function shutdown(signal: string) {
  logger.info({ signal }, 'stopping');
  setTimeout(() => {
    server.closeAllConnections();
  }, 8000).unref();
  const mailsAtRest = services.mailQueue.stop();
  server.close(() => {
    void mailsAtRest.then(() => {
      db.close();
      logger.info('stopped');
      process.exit(0);
    });
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
