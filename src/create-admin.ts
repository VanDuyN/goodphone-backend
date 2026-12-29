import { createAdmin } from './cli/create-admin.js';
import { loadConfig, readEnvironment } from './config.js';
import { createContainer } from './container.js';
import { openDatabase } from './db/index.js';

const env = readEnvironment();
const config = loadConfig(env);
const db = openDatabase(config.databasePath);
try {
  const { auth } = createContainer({ config, db });
  console.log(`Created the admin account ${await createAdmin(auth, env)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
