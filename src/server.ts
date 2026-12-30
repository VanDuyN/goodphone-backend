import { createApp } from './app.js';
import { loadConfig, readEnvironment } from './config.js';
import { createContainer, createMailer } from './container.js';
import { openDatabase } from './db/index.js';
import { createLogger } from './lib/logger.js';
import { repeat } from './lib/repeat.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const config = loadConfig(readEnvironment());
const db = openDatabase(config.databasePath);
const logger = createLogger(config.logLevel);
const services = createContainer({ config, db, logger, sendMail: createMailer(config, logger) });
const server = createApp({ config, db, services, logger }).listen(config.port, (error) => {
  if (error) throw error;
  logger.info({ port: config.port }, 'listening');
  services.mailQueue.start();
  repeat('stock alerts', 5 * MINUTE_MS, sendStockAlerts, logger);
  if (config.completeOrdersAfterDays > 0)
    repeat('complete orders', HOUR_MS, completeOrders, logger);
});

function completeOrders() {
  const orders = services.orders.completeDelivered(config.completeOrdersAfterDays);
  if (orders > 0) logger.info({ orders }, 'completed orders that were delivered long ago');
}

function sendStockAlerts() {
  const mails = services.stockAlerts.sendDue();
  if (mails > 0) logger.info({ mails }, 'told customers that a phone is back');
}

/** Lets running requests finish, but not for longer than most hosts wait before they kill. */
function shutdown(signal: string) {
  logger.info({ signal }, 'stopping');
  setTimeout(() => {
    server.closeAllConnections();
  }, 8000).unref();
  services.chat.close();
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
