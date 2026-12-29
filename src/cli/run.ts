import { loadConfig, readEnvironment, type Config } from '../config.js';
import { createContainer, type Container } from '../container.js';
import { openDatabase, type Db } from '../db/index.js';
import { createLogger } from '../lib/logger.js';

interface Context {
  config: Config;
  db: Db;
  services: Container;
  env: NodeJS.ProcessEnv;
  args: string[];
}

/** Runs a command on the configured database and prints what it returns, or why it failed. */
export async function runCommand(command: (context: Context) => Promise<string>): Promise<void> {
  try {
    const env = readEnvironment();
    const config = loadConfig(env);
    const db = openDatabase(config.databasePath);
    try {
      const services = createContainer({
        config,
        db,
        logger: createLogger(config.logLevel),
        sendMail: undefined,
      });
      console.log(await command({ config, db, services, env, args: process.argv.slice(2) }));
    } finally {
      db.close();
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
